import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function money(value: number) {
  return new Intl.NumberFormat("en-GB", { style: "currency", currency: "USD" }).format(value);
}

export function when(iso: string) {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(iso));
}

export function waitingFor(iso: string | null) {
  if (!iso) return "Not waiting";
  const minutes = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (minutes < 1) return "Waiting less than a minute. No model is being called.";
  if (minutes < 90) return `Waiting ${minutes} minute${minutes === 1 ? "" : "s"}. No model is being called.`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `Waiting ${hours} hours. No model is being called.`;
  const days = Math.round(hours / 24);
  return `Waiting ${days} days. The job is saved. No model is being called.`;
}
