import type { SpecEntry } from "@icon/shared/catalog";

/** The specification table, set condensed so long values fit on phones (§17). */
export function SpecTable({ specs }: { specs: SpecEntry[] }) {
  return (
    <table className="w-full border-collapse t-condensed">
      <tbody>
        {specs.map((spec) => (
          <tr key={spec.key} className="border-b border-neutral-200 align-top">
            <th scope="row" className="w-2/5 py-2.5 pr-4 text-left font-medium text-neutral-700">
              {spec.label}
            </th>
            <td className="py-2.5 font-medium [font-variant-numeric:tabular-nums]">
              {spec.display}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** A collapsible section (open by default from tablet up is left to the page). */
export function Section({
  title,
  children,
  open = false,
}: {
  title: string;
  children: React.ReactNode;
  open?: boolean;
}) {
  return (
    <details open={open} className="group border-t border-neutral-200">
      <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between t-subheading [&::-webkit-details-marker]:hidden">
        {title}
        <span
          aria-hidden="true"
          className="text-2xl leading-none text-neutral-500 group-open:rotate-45"
        >
          +
        </span>
      </summary>
      <div className="pb-6">{children}</div>
    </details>
  );
}
