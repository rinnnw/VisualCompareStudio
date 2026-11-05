/** File extensions the app imports (shared by the main process and the renderer). */
export const VIDEO_EXT = /\.(mp4|m4v|mov|webm|mkv|ogv|avi|mxf|ts|m2ts|mts|flv|wmv|y4m)$/i
export const IMAGE_EXT = /\.(png|jpe?g|webp|gif|bmp|avif|svg|ico|tiff?|heic|heif|exr|psd|dpx|jp2|j2k|qoi|hdr|tga|pfm)$/i
export const isMediaFile = (name: string): boolean => VIDEO_EXT.test(name) || IMAGE_EXT.test(name)
