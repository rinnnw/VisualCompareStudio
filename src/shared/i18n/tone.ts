/** Toast tone from its text, in either language (errors get a warning icon, "…ing" a spinner). */
export const BAD_TOAST =
  /失败|无法|错误|不支持|超时|太大|太少|对应不上|找不到|\b(fail(ed|s)?|can['’]t|cannot|could not|couldn['’]t|error|not supported|unsupported|timed out|too (large|big|few|small)|don['’]t match|not found)\b/i
export const BUSY_TOAST = /^正在|^(Opening|Saving|Loading|Preparing|Computing|Downloading|Creating)\b/
