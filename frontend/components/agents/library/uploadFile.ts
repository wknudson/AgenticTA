/** Read selected files before sending them so unreadable browser file handles fail clearly. */
export async function prepareUploadFile(file: File): Promise<Blob> {
  let bytes: ArrayBuffer;
  try {
    bytes = await file.arrayBuffer();
  } catch {
    throw new Error(`The browser could not read "${file.name}". Extract downloaded ZIPs first, then select the file directly from your computer. If an extension selected it, try the normal file picker.`);
  }
  if (bytes.byteLength !== file.size) {
    throw new Error(`The browser did not read all of "${file.name}". Select the original file again.`);
  }
  // A memory-backed Blob avoids relying on an extension's temporary file handle during fetch.
  return new Blob([bytes], { type: file.type || 'application/octet-stream' });
}
