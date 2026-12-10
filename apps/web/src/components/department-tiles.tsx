import type { CategoryNode } from "@icon/shared/catalog";
import { AppWindow, Cpu, Keyboard, Laptop, Package } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import Link from "next/link";

const ICONS: Record<string, LucideIcon> = {
  laptops: Laptop,
  components: Cpu,
  software: AppWindow,
  accessories: Keyboard,
};

/** The top-level departments, with their first few sub-categories as quick links. */
export function DepartmentTiles({ departments }: { departments: CategoryNode[] }) {
  return (
    <ul className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {departments.map((department) => {
        const Icon = ICONS[department.slug] ?? Package;
        return (
          <li key={department.id} className="rounded-md border border-neutral-200 p-4">
            <Link href={`/c/${department.slug}`} className="group flex min-h-11 flex-col gap-3">
              <Icon size={28} strokeWidth={1.75} aria-hidden="true" className="text-primary" />
              <span className="t-subheading group-hover:underline">{department.name}</span>
            </Link>
            {department.children.length > 0 && (
              <ul className="mt-1 hidden sm:block">
                {department.children.slice(0, 4).map((child) => (
                  <li key={child.id}>
                    <Link
                      href={`/c/${child.slug}`}
                      className="inline-flex min-h-11 items-center t-small text-neutral-700 hover:underline"
                    >
                      {child.name}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </li>
        );
      })}
    </ul>
  );
}
