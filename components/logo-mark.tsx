import Image from "next/image";

interface LogoMarkProps {
  className?: string;
  size?: number;
}

/** Clay brand mark tile for Overlap. */
export function LogoMark({ className, size = 36 }: LogoMarkProps) {
  return (
    <Image
      src="/logo-64.webp"
      alt=""
      width={size}
      height={size}
      aria-hidden="true"
      className={className ? `shrink-0 ${className}` : "shrink-0"}
    />
  );
}
