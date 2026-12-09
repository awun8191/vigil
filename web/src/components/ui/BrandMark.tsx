import { BRAND_MARKS, type BrandName } from "@/components/landing/brandMarks";

export function BrandMark({
  name,
  size = 24,
  color,
  className,
}: {
  name: BrandName;
  size?: number;
  color?: string;
  className?: string;
}) {
  const mark = BRAND_MARKS[name];
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      className={className}
      fill={color ?? mark.hex}
      aria-hidden="true"
      focusable="false"
    >
      <path d={mark.path} fillRule="evenodd" clipRule="evenodd" />
    </svg>
  );
}

export default BrandMark;
