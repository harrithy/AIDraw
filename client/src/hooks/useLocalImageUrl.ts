import { useEffect, useMemo, useState } from "react";
import { getLocalImagePreview } from "../lib/localImagePreview";
import { canReadLocalImage, readLocalImage } from "../lib/localImages";

/** 有本地副本时只向浏览器提供 blob URL，并在切换图片或卸载后释放。 */
export const useLocalImageUrl = (url: string | undefined): string | undefined => {
  const lookupUrl = url && canReadLocalImage(url) ? url : undefined;
  const lookup = useMemo(() => lookupUrl ? { url: lookupUrl } : undefined, [lookupUrl]);
  const [resolved, setResolved] = useState<{ lookup: { url: string }; displayUrl: string }>();

  useEffect(() => {
    if (!lookup) return;
    let active = true;
    let objectUrl: string | undefined;

    void readLocalImage(lookup.url)
      .then((blob) => active && blob ? getLocalImagePreview(blob) : undefined)
      .then((blob) => {
        if (!active) return;
        if (blob) objectUrl = URL.createObjectURL(blob);
        setResolved({ lookup, displayUrl: objectUrl ?? lookup.url });
      })
      .catch(() => {
        if (active) setResolved({ lookup, displayUrl: lookup.url });
      });

    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [lookup]);

  if (!lookup) return url;
  return resolved?.lookup === lookup ? resolved.displayUrl : undefined;
};
