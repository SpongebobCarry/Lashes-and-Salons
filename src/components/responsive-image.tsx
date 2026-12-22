import type { ComponentPropsWithoutRef } from "react";
import manifest from "../../image-manifest.json";

type ImageProps = Omit<ComponentPropsWithoutRef<"img">, "src" | "srcSet"> & {
  src: string;
  alt: string;
  fill?: boolean;
  priority?: boolean;
};

const images: Record<string, { src: string; avif?: string; webp?: string }> = manifest;

export default function ResponsiveImage({
  src,
  alt,
  sizes,
  fill,
  priority,
  style,
  loading,
  fetchPriority,
  ...props
}: ImageProps) {
  const image = images[src];
  const eager = priority || fetchPriority === "high";
  const slot = sizes ?? (fill || !props.width ? "100vw" : props.width + "px");

  return (
    <>
      {priority && image?.avif && (
        <link
          rel="preload"
          as="image"
          type="image/avif"
          imageSrcSet={image.avif}
          imageSizes={slot}
          fetchPriority="high"
        />
      )}
      <picture style={{ display: "contents" }}>
        {image?.avif && (
          <source style={{ display: "none" }} type="image/avif" srcSet={image.avif} sizes={slot} />
        )}
        <img
          {...props}
          alt={alt}
          decoding="async"
          loading={eager ? "eager" : (loading ?? "lazy")}
          fetchPriority={eager ? "high" : fetchPriority}
          style={
            fill
              ? { position: "absolute", inset: 0, width: "100%", height: "100%", ...style }
              : style
          }
          sizes={image?.webp ? slot : undefined}
          srcSet={image?.webp}
          src={image?.src ?? src}
        />
      </picture>
    </>
  );
}
