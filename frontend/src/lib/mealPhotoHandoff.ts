import { getFirebaseClientAuth } from "./firebase";

// Keep iOS camera capture inside the original tap. Hand off the File through
// client navigation only, without writing the image to storage or the URL.
let pending: { file: File; uid: string; timer: number } | undefined;

export function queueMealPhoto(file: File) {
  const uid = getFirebaseClientAuth().currentUser?.uid;
  if (!uid) return false;
  window.clearTimeout(pending?.timer);
  pending = { file, uid, timer: window.setTimeout(() => { pending = undefined; }, 30_000) };
  return true;
}

export function takeMealPhoto() {
  const photo = pending;
  if (!photo) return null;
  pending = undefined;
  window.clearTimeout(photo.timer);
  return photo.uid === getFirebaseClientAuth().currentUser?.uid ? photo.file : null;
}
