import type { SVGProps } from "react";
import { cornerRadius, type Media } from "../layout/mediaGeometry";

export function MediaOutline({ media, ...props }: { media: Media } & Pick<SVGProps<SVGElement>, "className" | "fill" | "stroke" | "strokeWidth" | "vectorEffect">) {
  const { widthUm, heightUm } = media;
  return media.shape === "ellipse"
    ? <ellipse {...props} cx={widthUm / 2} cy={heightUm / 2} rx={widthUm / 2} ry={heightUm / 2}/>
    : <rect {...props} width={widthUm} height={heightUm} rx={cornerRadius(media)}/>;
}
