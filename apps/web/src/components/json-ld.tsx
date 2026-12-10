import { serializeJsonLd } from "../lib/json-ld";

/**
 * The one place outside CMS pages that sets inner HTML (CLAUDE.md §7): a non-executable data
 * block whose content is escaped by serializeJsonLd, so it cannot end the element.
 */
export function JsonLd({ data }: { data: unknown }) {
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: serializeJsonLd(data) }}
    />
  );
}
