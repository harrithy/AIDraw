/** SVG 原件用于下载。页面只显示栅格预览，避免把 SVG 对象地址暴露给导航操作。 */
export const getLocalImagePreview = async (blob: Blob): Promise<Blob> => {
  if (blob.type.split(";")[0].trim().toLowerCase() !== "image/svg+xml") return blob;

  const sourceUrl = URL.createObjectURL(blob);
  try {
    const image = new Image();
    image.src = sourceUrl;
    await image.decode();

    const canvas = document.createElement("canvas");
    const scale = Math.min(1, 4096 / Math.max(image.naturalWidth, image.naturalHeight));
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("无法创建 SVG 预览");
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((preview) => preview ? resolve(preview) : reject(new Error("无法生成 SVG 预览")), "image/png");
    });
  } finally {
    URL.revokeObjectURL(sourceUrl);
  }
};
