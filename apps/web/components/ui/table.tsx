import type { ComponentProps } from "react";
// shadcn/ui table primitive adapted to the workspace's density and keyboard access.
export function Table(props: ComponentProps<"table">) {
  return (
    <div
      data-slot="table-container"
      className="scroll relative w-full overflow-x-auto"
      tabIndex={0}
      role="region"
      aria-label="Record table"
    >
      <table data-slot="table" {...props} />
    </div>
  );
}
export function TableHead(props: ComponentProps<"th">) {
  return <th data-slot="table-head" scope="col" {...props} />;
}
export function TableCell(props: ComponentProps<"td">) {
  return <td data-slot="table-cell" {...props} />;
}
