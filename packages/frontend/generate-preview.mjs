import sharp from "sharp";

await sharp("src/assets/Preview image.png")
  .resize(1200, 630, { fit: "cover", position: "center" })
  .png({ compressionLevel: 9 })
  .toFile("public/og-image.png");

console.log("wrote public/og-image.png");