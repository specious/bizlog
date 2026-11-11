//
// Hands a file to the person: a download in the browser. The object URL is
// released after the click has had its turn — revoking it in the same tick is
// usually fine but isn't guaranteed safe across browsers' download hand-off.
//
export function saveBlob(blob, filename) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10000)
}

// A name that is safe on every file system, from a business or period name.
export function safeFilename(name) {
  return (
    String(name)
      // eslint-disable-next-line no-control-regex -- control characters are the point
      .replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 80) || 'bizlog'
  )
}
