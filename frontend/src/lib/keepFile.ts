import { isApp, phone } from "../app/phone";

const base64Of = (content: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(content);
  });

/** Saves a file on the computer or phone. False when the user changed their mind. */
export async function keepFile(content: Blob, name: string): Promise<boolean> {
  if (isApp) return (await phone.saveFile({ name, type: content.type.split(";")[0], base64: await base64Of(content) })).saved;
  const link = document.createElement("a");
  link.href = URL.createObjectURL(content);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
  return true;
}
