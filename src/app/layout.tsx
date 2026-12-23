import type { Metadata, Viewport } from "next";
import "./globals.css";
import { NavTracker } from "@/components/nav-tracker";
import { HTML_LANG } from "@/lib/i18n/locale";
import { getLocale } from "@/lib/i18n/server";
import { I18nProvider } from "@/lib/i18n/client";

export const metadata: Metadata = {
  // Each page names itself; this is the site's name after it.
  title: { default: "DCG Deck Builder", template: "%s · DCG Deck Builder" },
  description: "Search cards and build decks for the Digimon Card Game",
  // The name under the icon on a phone's home screen, where a page title is cut
  // off after a dozen letters. Not `capable`: that is the memory gauge's.
  appleWebApp: { capable: false, title: "DCG Deck" },
};

/**
 * Tell the browser what colour this site is, instead of letting it guess.
 *
 * macOS Safari tints its toolbar with `theme-color`. With nothing declared it
 * SAMPLES the page instead, and with a single tab — where the tab strip
 * collapses into the toolbar — that sampled tint becomes a band sitting
 * directly above the page in some other colour. A second tab gives the strip
 * its space back, which is why the band appeared to come and go with the tab
 * count.
 *
 * The value is `--color-bg` from globals.css converted to sRGB. Keep the two in
 * step by hand: a meta tag can't read a CSS variable.
 *
 * NOT setting `colorScheme: "dark"` here, even though this app has exactly one
 * theme and it is dark. It would be the honest declaration, and it also hands
 * the native form controls to the browser's dark rendering — the filter panel's
 * checkboxes go from white to a dull grey. That's a visible change to something
 * nobody complained about, so it belongs in its own decision.
 */
export const viewport: Viewport = {
  themeColor: "#02142e",
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // Read here, once, for the whole tree: `lang` has to be right on the very
  // first byte (see HTML_LANG), and every client component below reads the
  // locale from the provider rather than from a cookie of its own.
  const locale = await getLocale();
  return (
    <html lang={HTML_LANG[locale]} className="h-full antialiased">
      {/* `relative z-10`: the backdrop in globals.css is a fixed ::before /
          ::after on the body, so the app has to sit above it. */}
      <body className="min-h-full flex flex-col relative z-10">
        {/* Counts client-side navigations so BackLink knows whether the entry
            behind us is ours. Renders nothing. */}
        <NavTracker />
        <I18nProvider locale={locale}>{children}</I18nProvider>
      </body>
    </html>
  );
}
