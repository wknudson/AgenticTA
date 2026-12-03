import assert from 'node:assert/strict';
import { test } from 'node:test';
import { prepareUploadFile } from '../components/agents/library/uploadFile';

test('selected file bytes and content type survive the multipart snapshot', async () => {
  const file = new File(['Algebra notes: x² + 5x + 6'], 'notes.txt', { type: 'text/plain' });
  const snapshot = await prepareUploadFile(file);
  assert.equal(await snapshot.text(), await file.text());
  assert.equal(snapshot.type, 'text/plain');
  const form = new FormData();
  form.append('files', snapshot, file.name);
  const uploaded = form.get('files') as File;
  assert.equal(uploaded.name, 'notes.txt');
  assert.equal(await uploaded.text(), await file.text());
});

test('unreadable extension file handles produce an actionable error before fetching', async () => {
  const file = new File(['notes'], 'notes.txt');
  file.arrayBuffer = async () => { throw new DOMException('Unreadable file', 'NotReadableError'); };
  await assert.rejects(prepareUploadFile(file), /could not read.*notes\.txt.*normal file picker/);
});

test('a partial file read is rejected', async () => {
  const file = new File(['notes'], 'notes.txt');
  file.arrayBuffer = async () => new ArrayBuffer(2);
  await assert.rejects(prepareUploadFile(file), /did not read all/);
});
