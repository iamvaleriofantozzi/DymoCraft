import type { DymoDocument } from "../document/schema";

export type Media = DymoDocument["media"];

const profileRadii = new Map([
  ["S0929120", 2_000],
  ["30332", 2_000],
  ["30333", 1_000],
  ["S0722530", 1_000],
]);

export function cornerRadius(media: Media) {
  if (media.shape === "ellipse") return 0;
  const shortestSide = Math.min(media.widthUm, media.heightUm);
  const automatic = Math.min(2_000, Math.round(shortestSide * 0.08));
  return Math.min(profileRadii.get(media.id) ?? automatic, shortestSide / 2);
}


export function designMedia({ media, orientation }: Pick<DymoDocument, "media" | "orientation">): Media {
  return orientation === "rotated" ? { ...media, widthUm: media.heightUm, heightUm: media.widthUm } : media;
}
