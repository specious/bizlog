import AttachmentViewer from './AttachmentViewer.jsx'
import { createEntryEvidence } from '../lib/entry-evidence.js'

//
// Opens a logged entry's files in the full-size viewer straight from the
// home list's thumbnails. Where the files come from — still on this device,
// or fetched from Drive one at a time as each is shown — is
// createEntryEvidence's business; a failure (offline, signed out, the file
// was deleted in Drive) appears in the viewer itself with a link to the
// entry's Drive location, rather than as a toast over a dismissed screen.
//
export default function EntryFilesViewer(props) {
  const evidence = createEntryEvidence(props.entry, { startIndex: props.index })

  return (
    <AttachmentViewer
      items={evidence.items}
      index={evidence.index()}
      onIndex={evidence.setIndex}
      onClose={props.onClose}
      onLoad={evidence.load}
    />
  )
}
