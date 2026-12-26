import Link from "next/link";
import { contactEmail } from "@/lib/contact";

function socialUrl(value: string | undefined) {
  if (!value?.trim()) return null;

  try {
    const url = new URL(value.trim());
    return url.protocol === "https:" && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

export default function SiteFooter() {
  const socials = [
    { platform: "Instagram", href: socialUrl(process.env.BOOKLOOP_INSTAGRAM_URL) },
    { platform: "Facebook", href: socialUrl(process.env.BOOKLOOP_FACEBOOK_URL) },
    { platform: "TikTok", href: socialUrl(process.env.BOOKLOOP_TIKTOK_URL) },
  ];

  return <footer className="site-footer bl-site-footer">
    <span>Made for people who say “just one more book.”</span>
    <nav className="bl-footer-links" aria-label="Bookloop contact and social links">
      <Link href="/contact">Contact Us</Link>
      <a href={`mailto:${contactEmail}`}>Email Bookloop</a>
      {socials.map(({ platform, href }) => href && (
        <a key={platform} href={href}>Bookloop on {platform}</a>
      ))}
    </nav>
    <span>Go on, take the long way <span aria-hidden="true">✳</span></span>
  </footer>;
}
