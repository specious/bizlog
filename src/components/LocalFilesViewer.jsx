import { createSignal, onCleanup } from 'solid-js'
import AttachmentViewer from './AttachmentViewer.jsx'
import { canShowAsImage, kindOf } from '../lib/attachments.js'
import { releasePdf } from '../lib/pdf.js'

//
// Files held on this device, full screen and read-only. props: files, onClose,
// and `release` — true when nothing else is showing these files, so a PDF's
// parsed copy can go too.
//
export default function LocalFilesViewer(props) {
  const items = props.files.map((file, i) => ({
    id: i,
    file,
    previewUrl: canShowAsImage(file) ? URL.createObjectURL(file) : null,
  }))
  const [index, setIndex] = createSignal(0)

  onCleanup(() => {
    // Later, not now: the viewer's fading copy is still drawing them.
    setTimeout(() => {
      for (const item of items) if (item.previewUrl) URL.revokeObjectURL(item.previewUrl)
    }, 1000)
    if (props.release) {
      for (const item of items) if (kindOf(item.file) === 'pdf') releasePdf(item.file)
    }
  })

  return (
    <AttachmentViewer items={items} index={index()} onIndex={setIndex} onClose={props.onClose} />
  )
}
