"""Generates the image-quality assets the app ships and the reference values its tests use.

Runs on GitHub Actions (.github/workflows/iqa-assets.yml), which has the network access needed
to download the official weights. Outputs:

  resources/models/lpips_alex_v0.1.onnx      LPIPS (AlexNet backbone, v0.1 linear layers),
                                             inputs a, b: float32 [1, 3, H, W] in [-1, 1]
  src/renderer/src/core/iqa/niqe_params.json pristine MVG model used by NIQE (pyiqa "original")
  tests/fixtures/iqa/reference.json          NIQE (pyiqa) and LPIPS (lpips package) on the fixtures
  tests/fixtures/iqa/gray/*.png              pyiqa's rounded YIQ luma of each fixture (NIQE input)
  tests/fixtures/iqa/geometry/*_up.png       LR fixtures upsampled with pyiqa's MATLAB imresize (bicubic)
  tests/fixtures/iqa/niqe_debug.json         NIQE intermediates per fixture: score on the gray
                                             image, per-feature means, block counts

An existing ONNX model is kept (set REEXPORT=1 to export it again) so reruns don't churn the
10 MB file; it is still checked against PyTorch every run.

The ONNX model is checked against the PyTorch model before anything is written.
"""

import glob
import json
import os
import sys

import lpips
import numpy as np
import onnxruntime as ort
import pyiqa
import torch
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
FIXTURES = os.path.join(ROOT, 'tests', 'fixtures', 'iqa')
MODEL = os.path.join(ROOT, 'resources', 'models', 'lpips_alex_v0.1.onnx')
NIQE_PARAMS = os.path.join(ROOT, 'src', 'renderer', 'src', 'core', 'iqa', 'niqe_params.json')
REFERENCE = os.path.join(FIXTURES, 'reference.json')


def load_rgb(path: str) -> torch.Tensor:
    """[1, 3, H, W] float32 in [0, 1], exactly the 8-bit values of the file."""
    arr = np.asarray(Image.open(path).convert('RGB'), dtype=np.float32) / 255.0
    return torch.from_numpy(arr).permute(2, 0, 1).unsqueeze(0).contiguous()


class LpipsOnnx(torch.nn.Module):
    def __init__(self, net: lpips.LPIPS):
        super().__init__()
        self.net = net

    def forward(self, a: torch.Tensor, b: torch.Tensor) -> torch.Tensor:
        # inputs already in [-1, 1]; output [1] (spatially averaged distance)
        return self.net(a, b, normalize=False).reshape(-1)


def main() -> None:
    torch.set_grad_enabled(False)
    os.makedirs(os.path.dirname(MODEL), exist_ok=True)
    os.makedirs(os.path.dirname(NIQE_PARAMS), exist_ok=True)

    # ---- LPIPS → ONNX -------------------------------------------------------------------------
    net = lpips.LPIPS(net='alex', version='0.1', verbose=False).eval()
    wrapper = LpipsOnnx(net).eval()
    dummy = torch.rand(1, 3, 128, 160) * 2 - 1
    if os.environ.get('REEXPORT') == '1' or not os.path.exists(MODEL):
      torch.onnx.export(
          wrapper,
          (dummy, dummy.flip(-1)),
          MODEL,
          input_names=['a', 'b'],
          output_names=['distance'],
          dynamic_axes={'a': {2: 'h', 3: 'w'}, 'b': {2: 'h', 3: 'w'}},
          opset_version=17,
          dynamo=False,
      )
    sess = ort.InferenceSession(MODEL, providers=['CPUExecutionProvider'])

    # ---- NIQE parameters ----------------------------------------------------------------------
    niqe_metric = pyiqa.create_metric('niqe', device='cpu', as_loss=False)
    niqe_net = niqe_metric.net
    with open(NIQE_PARAMS, 'w') as f:
        json.dump(
            {
                'source': 'pyiqa ' + pyiqa.__version__ + ' NIQE (version "original": niqe_modelparameters.mat, Mittal et al. 2012)',
                'mu': [float(v) for v in niqe_net.mu_pris_param.double().numpy().ravel()],
                'cov': [[float(v) for v in row] for row in niqe_net.cov_pris_param.double().numpy()],
            },
            f,
        )

    # ---- reference values ---------------------------------------------------------------------
    files = sorted(glob.glob(os.path.join(FIXTURES, '*.png')))
    if not files:
        sys.exit('no fixtures')
    ref = {
        'generator': {
            'torch': torch.__version__,
            'lpips': getattr(lpips, '__version__', 'unknown'),
            'pyiqa': pyiqa.__version__,
            'onnxruntime': ort.__version__,
        },
        'niqe': {},
        'lpips': {},
        'lpips_onnx_max_abs_error': 0.0,
    }
    for path in files:
        name = os.path.basename(path)
        ref['niqe'][name] = float(niqe_metric(load_rgb(path)).item())

    worst = 0.0
    for path in files:
        name = os.path.basename(path)
        if name.endswith('_ref.png'):
            continue
        ref_name = name.split('_')[0] + '_ref.png'
        a = load_rgb(os.path.join(FIXTURES, ref_name)) * 2 - 1
        b = load_rgb(path) * 2 - 1
        torch_val = float(net(a, b, normalize=False).item())
        onnx_val = float(sess.run(None, {'a': a.numpy(), 'b': b.numpy()})[0][0])
        worst = max(worst, abs(torch_val - onnx_val))
        ref['lpips'][f'{ref_name}|{name}'] = torch_val
    ref['lpips_onnx_max_abs_error'] = worst

    # ---- NIQE intermediates (to validate ports step by step) ---------------------------------
    from pyiqa.archs.func_util import diff_round, normalize_img_with_gauss
    from pyiqa.archs.niqe_arch import compute_feature, niqe as niqe_fn
    from pyiqa.matlab_utils import blockproc, imresize, nanmean
    from pyiqa.utils.color_util import to_y_channel

    gray_dir = os.path.join(FIXTURES, 'gray')
    os.makedirs(gray_dir, exist_ok=True)
    mu_p = niqe_net.mu_pris_param.double().unsqueeze(0)
    cov_p = niqe_net.cov_pris_param.double().unsqueeze(0)
    debug = {}
    for path in files:
        name = os.path.basename(path)
        gray = diff_round(to_y_channel(load_rgb(path), 255, 'yiq')).double()
        Image.fromarray(gray[0, 0].numpy().astype(np.uint8)).save(os.path.join(gray_dir, name))
        img = gray
        h, w = img.shape[-2:]
        img = img[..., : (h // 96) * 96, : (w // 96) * 96]
        dist = []
        for scale in (1, 2):
            dist.append(blockproc(normalize_img_with_gauss(img, padding='replicate'), [96 // scale, 96 // scale], fun=compute_feature))
            if scale == 1:
                img = imresize(img / 255.0, scale=0.5, antialiasing=True) * 255.0
                half = img
        dist = torch.cat(dist, -1)
        debug[name] = {
            'niqe_from_gray': float(niqe_fn(gray, mu_p, cov_p).item()),
            'blocks': int(dist.shape[1]),
            'nan_rows': int(torch.isnan(dist).any(dim=2).sum().item()),
            'mu': [float(v) for v in nanmean(dist, dim=1)[0]],
            'first_block': [float(v) for v in dist[0, 0]],
            'half_sum': float(half.sum().item()),
            'half_first': [float(v) for v in half[0, 0, 0, :8]],
        }
    with open(os.path.join(FIXTURES, 'niqe_debug.json'), 'w') as f:
        json.dump(debug, f, indent=1)

    # ---- PSNR / SSIM as BasicSR computes them (basicsr/metrics/psnr_ssim.py, verbatim logic) ----
    import cv2

    def bgr_to_y(img):  # basicsr.utils.color_util.bgr2ycbcr(img / 255., y_only=True) * 255.
        img = img.astype(np.float32) / 255.0
        return (np.dot(img, [24.966, 128.553, 65.481]) + 16.0)[..., None]

    def basicsr_psnr(img, img2, crop, y):
        img = img.astype(np.float64)
        img2 = img2.astype(np.float64)
        if crop:
            img = img[crop:-crop, crop:-crop, ...]
            img2 = img2[crop:-crop, crop:-crop, ...]
        if y:
            img, img2 = bgr_to_y(img.astype(np.float32) ), bgr_to_y(img2.astype(np.float32))
        img = img.astype(np.float64)
        img2 = img2.astype(np.float64)
        mse = np.mean((img - img2) ** 2)
        return float('inf') if mse == 0 else float(10.0 * np.log10(255.0 * 255.0 / mse))

    def _ssim(img, img2):
        c1 = (0.01 * 255) ** 2
        c2 = (0.03 * 255) ** 2
        kernel = cv2.getGaussianKernel(11, 1.5)
        window = np.outer(kernel, kernel.transpose())
        mu1 = cv2.filter2D(img, -1, window)[5:-5, 5:-5]
        mu2 = cv2.filter2D(img2, -1, window)[5:-5, 5:-5]
        mu1_sq, mu2_sq, mu1_mu2 = mu1 ** 2, mu2 ** 2, mu1 * mu2
        sigma1_sq = cv2.filter2D(img ** 2, -1, window)[5:-5, 5:-5] - mu1_sq
        sigma2_sq = cv2.filter2D(img2 ** 2, -1, window)[5:-5, 5:-5] - mu2_sq
        sigma12 = cv2.filter2D(img * img2, -1, window)[5:-5, 5:-5] - mu1_mu2
        m = ((2 * mu1_mu2 + c1) * (2 * sigma12 + c2)) / ((mu1_sq + mu2_sq + c1) * (sigma1_sq + sigma2_sq + c2))
        return m.mean()

    def basicsr_ssim(img, img2, crop, y):
        img = img.astype(np.float64)
        img2 = img2.astype(np.float64)
        if crop:
            img = img[crop:-crop, crop:-crop, ...]
            img2 = img2[crop:-crop, crop:-crop, ...]
        if y:
            img, img2 = bgr_to_y(img.astype(np.float32)), bgr_to_y(img2.astype(np.float32))
        img = img.astype(np.float64)
        img2 = img2.astype(np.float64)
        return float(np.mean([_ssim(img[..., i], img2[..., i]) for i in range(img.shape[2])]))

    # ---- geometry: LR inputs upsampled with MATLAB bicubic, outputs a few pixels smaller -------
    from pyiqa.matlab_utils import imresize as matlab_imresize

    geo_dir = os.path.join(FIXTURES, 'geometry')
    ref['geometry'] = {}
    for name in sorted(os.listdir(geo_dir)) if os.path.isdir(geo_dir) else []:
        if not name.endswith('.png') or name.endswith('_up.png'):
            continue
        sample = name.split('_')[0]
        gt = cv2.imread(os.path.join(FIXTURES, sample + '_ref.png'), cv2.IMREAD_COLOR)
        img = cv2.imread(os.path.join(geo_dir, name), cv2.IMREAD_COLOR)
        entry = {}
        if '_lr' in name:
            k = int(name.split('_lr')[1].split('.')[0])
            rgb = torch.from_numpy(img[..., ::-1].copy()).permute(2, 0, 1).unsqueeze(0)  # uint8, RGB
            up = matlab_imresize(rgb, scale=k).squeeze(0).permute(1, 2, 0).numpy()  # uint8 (rounded)
            up_name = name.replace('.png', '_up.png')
            Image.fromarray(up).save(os.path.join(geo_dir, up_name))
            img = up[..., ::-1].copy()  # back to BGR for the BasicSR functions
            entry['upsampled'] = up_name
            entry['k'] = k
        h = min(gt.shape[0], img.shape[0])
        w = min(gt.shape[1], img.shape[1])
        a, b = gt[:h, :w], img[:h, :w]
        entry.update({
            'common': [w, h],
            'psnr_rgb': basicsr_psnr(a, b, 0, False),
            'ssim_rgb': basicsr_ssim(a, b, 0, False),
            'psnr_y': basicsr_psnr(a, b, 0, True),
            'ssim_y': basicsr_ssim(a, b, 0, True),
        })
        ref['geometry'][name] = entry

    ref['basicsr'] = {}
    for path in files:
        name = os.path.basename(path)
        if name.endswith('_ref.png'):
            continue
        ref_name = name.split('_')[0] + '_ref.png'
        a = cv2.imread(os.path.join(FIXTURES, ref_name), cv2.IMREAD_COLOR)  # BGR uint8, like BasicSR
        b = cv2.imread(path, cv2.IMREAD_COLOR)
        ref['basicsr'][f'{ref_name}|{name}'] = {
            'psnr_rgb': basicsr_psnr(a, b, 0, False),
            'ssim_rgb': basicsr_ssim(a, b, 0, False),
            'psnr_y': basicsr_psnr(a, b, 0, True),
            'ssim_y': basicsr_ssim(a, b, 0, True),
            'psnr_y_crop4': basicsr_psnr(a, b, 4, True),
            'ssim_y_crop4': basicsr_ssim(a, b, 4, True),
        }
    if worst > 1e-4:
        sys.exit(f'ONNX export does not match PyTorch (max abs error {worst})')

    with open(REFERENCE, 'w') as f:
        json.dump(ref, f, indent=2)
    print(json.dumps(ref, indent=2))
    print('model size', os.path.getsize(MODEL))


if __name__ == '__main__':
    main()
