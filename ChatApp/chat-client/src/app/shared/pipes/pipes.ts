import { Pipe, PipeTransform } from '@angular/core';
import { mediaUrl } from '../../core/util/http-utils';

const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();

export function formatClock(d: Date): string {
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

/** Chat-list style time: clock today, "Yesterday", weekday this week, otherwise a short date. */
export function formatChatTime(value: string | Date | null | undefined, now = new Date()): string {
  if (!value) return '';
  const d = new Date(value);
  if (isNaN(d.getTime())) return '';
  if (sameDay(d, now)) return formatClock(d);
  const y = new Date(now); y.setDate(now.getDate() - 1);
  if (sameDay(d, y)) return 'Yesterday';
  const diffDays = (now.getTime() - d.getTime()) / 86_400_000;
  if (diffDays < 7) return d.toLocaleDateString([], { weekday: 'long' });
  return d.toLocaleDateString([], { day: '2-digit', month: '2-digit', year: 'numeric' });
}

export function formatDateLabel(value: string | Date, now = new Date()): string {
  const d = new Date(value);
  if (sameDay(d, now)) return 'Today';
  const y = new Date(now); y.setDate(now.getDate() - 1);
  if (sameDay(d, y)) return 'Yesterday';
  return d.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric' });
}

export function formatLastSeen(value: string | null | undefined, now = new Date()): string {
  if (!value) return 'offline';
  const d = new Date(value);
  if (sameDay(d, now)) return `last seen today at ${formatClock(d)}`;
  const y = new Date(now); y.setDate(now.getDate() - 1);
  if (sameDay(d, y)) return `last seen yesterday at ${formatClock(d)}`;
  return `last seen ${d.toLocaleDateString([], { day: '2-digit', month: '2-digit', year: 'numeric' })} at ${formatClock(d)}`;
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

@Pipe({ name: 'chatTime' })
export class ChatTimePipe implements PipeTransform { transform(v: string | Date | null | undefined) { return formatChatTime(v); } }

@Pipe({ name: 'clock' })
export class ClockPipe implements PipeTransform { transform(v: string | Date | null | undefined) { return v ? formatClock(new Date(v)) : ''; } }

@Pipe({ name: 'lastSeen' })
export class LastSeenPipe implements PipeTransform { transform(v: string | null | undefined) { return formatLastSeen(v); } }

@Pipe({ name: 'fileSize' })
export class FileSizePipe implements PipeTransform { transform(v: number) { return formatFileSize(v); } }

@Pipe({ name: 'media' })
export class MediaPipe implements PipeTransform { transform(v: string | null | undefined) { return mediaUrl(v); } }
