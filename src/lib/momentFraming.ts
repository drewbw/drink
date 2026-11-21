/** Match the camera's centered, filling preview without stretching the captured photograph. */
export function momentPhotoCrop(width: number, height: number, aspect: number) {
  if (![width, height, aspect].every((value) => Number.isFinite(value) && value > 0)) throw new Error('The camera returned invalid photo dimensions. Please take another photo.');
  const cropWidth = Math.max(1, Math.floor(Math.min(width, height * aspect)));
  const cropHeight = Math.max(1, Math.floor(Math.min(height, width / aspect)));
  return { originX: Math.floor((width - cropWidth) / 2), originY: Math.floor((height - cropHeight) / 2), width: cropWidth, height: cropHeight };
}
