const colors = [
  { fill: "bg-blue-50 dark:bg-blue-950", ink: "text-blue-800 dark:text-blue-200" },
  { fill: "bg-teal-50 dark:bg-teal-950", ink: "text-teal-800 dark:text-teal-200" },
  { fill: "bg-amber-50 dark:bg-amber-950", ink: "text-amber-800 dark:text-amber-200" },
  { fill: "bg-violet-50 dark:bg-violet-950", ink: "text-violet-800 dark:text-violet-200" },
];

export function categoryColor(index: number) {
  return index < 0 ? undefined : colors[index % colors.length];
}
