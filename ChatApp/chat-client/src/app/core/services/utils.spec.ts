import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { describe, expect, it, beforeEach } from 'vitest';
import { FileUploadService } from './file-upload.service';
import { computeStatus, previewOf } from './chat-store.service';
import { ConversationMember } from '../models/models';
import { formatChatTime, formatDateLabel, formatFileSize, formatLastSeen } from '../../shared/pipes/pipes';
import { errorMessage } from '../util/http-utils';
import { HttpErrorResponse } from '@angular/common/http';

const member = (userId: string, read: number | null, delivered: number | null): ConversationMember =>
  ({ userId, displayName: userId, userName: userId, profilePicture: null, role: 'Member', joinedAt: '', lastReadMessageId: read, lastDeliveredMessageId: delivered, isOnline: false, lastSeen: null });

describe('message status', () => {
  it('private chat: Sent -> Delivered -> Read', () => {
    expect(computeStatus(5, 'me', [member('me', null, null), member('bob', null, null)])).toBe('Sent');
    expect(computeStatus(5, 'me', [member('me', null, null), member('bob', null, 5)])).toBe('Delivered');
    expect(computeStatus(5, 'me', [member('me', null, null), member('bob', 5, 5)])).toBe('Read');
  });
  it('group: needs every other member', () => {
    expect(computeStatus(9, 'me', [member('me', null, null), member('a', 9, 9), member('b', null, null)])).toBe('Sent');
    expect(computeStatus(9, 'me', [member('me', null, null), member('a', 9, 9), member('b', null, 9)])).toBe('Delivered');
    expect(computeStatus(9, 'me', [member('me', null, null), member('a', 9, 9), member('b', 12, 12)])).toBe('Read');
  });
  it('a read message is also delivered even if only the read watermark moved', () => {
    expect(computeStatus(3, 'me', [member('me', null, null), member('bob', 4, null)])).toBe('Read');
  });
});

describe('formatting helpers', () => {
  const now = new Date('2026-11-27T12:00:00');
  it('previewOf covers text, attachments and deleted', () => {
    expect(previewOf('hello', 'Text')).toBe('hello');
    expect(previewOf(null, 'Image')).toBe('📷 Photo');
    expect(previewOf('secret', 'Text', true)).toBeNull();
    expect(previewOf('x'.repeat(300), 'Text')!.length).toBe(100);
  });
  it('chat time: today / yesterday / older', () => {
    expect(formatChatTime('2026-11-26T09:00:00', now)).toBe('Yesterday');
    expect(formatChatTime('2025-01-05T09:00:00', now)).toMatch(/2025/);
    expect(formatChatTime(null, now)).toBe('');
    expect(formatDateLabel('2026-11-27T01:00:00', now)).toBe('Today');
    expect(formatDateLabel('2026-11-26T01:00:00', now)).toBe('Yesterday');
  });
  it('last seen and file size', () => {
    expect(formatLastSeen(null)).toBe('offline');
    expect(formatLastSeen('2026-11-26T10:00:00', now)).toContain('yesterday');
    expect(formatFileSize(512)).toBe('512 B');
    expect(formatFileSize(1536)).toBe('1.5 KB');
    expect(formatFileSize(5 * 1024 * 1024)).toBe('5.0 MB');
  });
  it('errorMessage prefers server validation errors and unwraps hub errors', () => {
    expect(errorMessage(new HttpErrorResponse({ status: 400, error: { title: 'Validation failed', errors: { Password: ['Too short.'] } } }))).toBe('Too short.');
    expect(errorMessage(new HttpErrorResponse({ status: 0 }))).toContain('Cannot reach');
    expect(errorMessage(new Error("An unexpected error occurred invoking 'SendMessage' on the server. HubException: Conversation not found."))).toBe('Conversation not found.');
  });
});

describe('FileUploadService.validate', () => {
  beforeEach(() => TestBed.configureTestingModule({ providers: [provideHttpClient()] }));
  const svc = () => TestBed.runInInjectionContext(() => new FileUploadService());
  const file = (name: string, size = 10) => new File([new Uint8Array(size)], name);
  it('accepts whitelisted types and rejects the rest', () => {
    expect(svc().validate(file('a.png'))).toBeNull();
    expect(svc().validate(file('a.PDF'))).toBeNull();
    expect(svc().validate(file('virus.exe'))).toMatch(/not allowed/);
    expect(svc().validate(file('x.svg'))).toMatch(/not allowed/);
    expect(svc().validate(file('empty.png', 0))).toMatch(/empty/);
    expect(svc().validate(new File([new Uint8Array(1)], 'big.zip'))).toBeNull();
  });
});
