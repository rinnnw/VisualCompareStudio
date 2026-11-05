declare global {
  interface Window {
    vcs?: { platform: string; isElectron: boolean }
  }
}
export {}
