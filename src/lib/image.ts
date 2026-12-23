import { MAX_PROOF_BYTES } from "./constants";

const TYPES = ["image/jpeg", "image/png", "image/webp"];
const MAX_SIDE = 2000;

/**
 * 올리기 전에 브라우저에서 이미지를 다시 그려 JPEG으로 만든다.
 * 촬영 위치 같은 사진 속 부가정보(EXIF)가 사라지고, 용량도 5MB 아래로 줄어든다.
 */
export async function cleanImage(file: File): Promise<Blob> {
  if (!TYPES.includes(file.type)) throw new Error("JPG, PNG, WEBP 이미지만 올릴 수 있어요.");

  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" }).catch(() => {
    throw new Error("이미지를 읽지 못했어요. 다른 이미지를 선택해 주세요.");
  });
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();

  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", 0.85));
  if (!blob) throw new Error("이미지를 변환하지 못했어요. 다른 이미지를 선택해 주세요.");
  if (blob.size > MAX_PROOF_BYTES) throw new Error("이미지는 5MB까지 올릴 수 있어요.");
  return blob;
}
