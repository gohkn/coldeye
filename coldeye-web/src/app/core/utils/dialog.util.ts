export function handleDialogCancel(event: Event, onClose: () => void): void {
  event.preventDefault();
  onClose();
}

export function handleDialogBackdropClick(
  dlg: HTMLDialogElement | undefined,
  event: MouseEvent,
  onClose: () => void,
): void {
  if (!dlg || event.target !== dlg) return;
  if ('closedBy' in HTMLDialogElement.prototype) return;
  const rect = dlg.getBoundingClientRect();
  const isDialogContent =
    rect.top <= event.clientY &&
    event.clientY <= rect.top + rect.height &&
    rect.left <= event.clientX &&
    event.clientX <= rect.left + rect.width;
  if (!isDialogContent) {
    onClose();
  }
}
