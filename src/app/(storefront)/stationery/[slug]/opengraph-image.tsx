import { browseRootOf, findDevice } from "@/lib/catalog/devices";
import { deviceSeo } from "@/lib/seo/device-content";
import { renderOgImage, OG_SIZE, OG_CONTENT_TYPE } from "@/lib/og";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;
export const alt = "Y2KASE stationery";

export default async function Image({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const device = findDevice(slug);
  if (!device || browseRootOf(device) !== "stationery") {
    return renderOgImage({ eyebrow: "Stationery", title: "Stickers, notebooks and pens" });
  }
  const seo = deviceSeo(slug, device.label);
  return renderOgImage({
    eyebrow: "Stationery",
    title: seo.heading,
    emoji: device.icon,
  });
}
