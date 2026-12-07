import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full text-sm font-medium transition disabled:pointer-events-none disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
  {
    variants: {
      variant: {
        default: "bg-accent-fill text-white hover:bg-[#6d28d9]",
        outline: "border border-line bg-transparent text-paper hover:bg-white/5",
        ghost: "text-muted hover:text-paper",
        danger: "border border-clay/70 text-clay hover:bg-clay/10",
      },
      size: {
        default: "h-10 px-4",
        sm: "h-8 px-3 text-xs tracking-wide",
        lg: "h-12 px-6",
      },
    },
    defaultVariants: { variant: "default", size: "default" },
  },
);

export function Button({
  className,
  variant,
  size,
  ...props
}: React.ComponentProps<"button"> & VariantProps<typeof buttonVariants>) {
  return <button className={cn(buttonVariants({ variant, size }), className)} {...props} />;
}
