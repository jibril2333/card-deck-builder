import Image from "next/image";
import Link from "next/link";
import icon from "@/app/icon.svg";
import { cn } from "@/lib/utils";
import { SITE_NAME } from "@/lib/site";

/**
 * The site's icon and name, linking home. The icon is the same file the
 * browser tab uses. `rail` is the 56px sidebar column, which has room for the
 * icon alone until it widens at `lg`.
 */
export function SiteBrand({ rail = false }: { rail?: boolean }) {
  return (
    <Link
      href="/"
      aria-label={SITE_NAME}
      className={cn(
        "flex items-center gap-2 min-w-0",
        rail && "justify-center lg:justify-start",
      )}
    >
      <Image src={icon} alt="" className="w-6 h-6 shrink-0" />
      <span
        className={cn(
          "font-semibold tracking-tight truncate",
          rail && "hidden lg:inline",
        )}
      >
        {SITE_NAME}
      </span>
    </Link>
  );
}
