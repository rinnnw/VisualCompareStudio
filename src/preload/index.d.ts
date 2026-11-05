import type { VcsApi } from '../shared/media-types'

declare global {
  interface Window {
    /** Present only inside the Electron app. */
    vcs?: VcsApi
  }
}
export {}
