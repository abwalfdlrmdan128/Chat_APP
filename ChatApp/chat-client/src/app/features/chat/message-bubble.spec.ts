import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { describe, expect, it } from 'vitest';
import { Conversation, Message } from '../../core/models/models';
import { AuthService } from '../../core/services/auth.service';
import { MessageBubble } from './message-bubble';

const base: Message = {
  id: 1, conversationId: 'c1', senderId: 'me', senderName: 'Me', senderPicture: null, content: 'hello world', messageType: 'Text',
  createdAt: '2026-01-01T10:00:00Z', updatedAt: null, isEdited: false, isDeleted: false, replyTo: null, attachments: [], reactions: [], status: 'Sent', clientMessageId: null,
};
const conv = { id: 'c1', isGroup: false, myRole: 'Member', members: [
  { userId: 'me', lastReadMessageId: null, lastDeliveredMessageId: null }, { userId: 'bob', lastReadMessageId: 1, lastDeliveredMessageId: 1 }] } as unknown as Conversation;

function render(m: Partial<Message>, c: Conversation = conv) {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({ providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()] });
  TestBed.inject(AuthService).setUser({ id: 'me', userName: 'me', email: '', fullName: '', displayName: 'Me', profilePicture: null, bio: null, createdAt: '' });
  const f = TestBed.createComponent(MessageBubble);
  f.componentRef.setInput('message', { ...base, ...m });
  f.componentRef.setInput('conversation', c);
  f.detectChanges();
  return f;
}

describe('MessageBubble', () => {
  it('shows text, time and a blue "read" tick on my message once everyone read it', () => {
    const el = render({ status: 'Read' }).nativeElement as HTMLElement;
    expect(el.textContent).toContain('hello world');
    expect(el.querySelector('.tick.read')).not.toBeNull();
    expect(el.querySelector('.wrap.mine')).not.toBeNull();
  });

  it('shows a deleted placeholder and hides the action menu', () => {
    const el = render({ isDeleted: true, content: null }).nativeElement as HTMLElement;
    expect(el.textContent).toContain('This message was deleted');
    expect(el.querySelector('.menu-btn')).toBeNull();
  });

  it('shows the edited label, reply preview and grouped reactions', () => {
    const el = render({ isEdited: true, replyTo: { id: 0, senderId: 'bob', senderName: 'Bob', content: 'original', messageType: 'Text', isDeleted: false }, reactions: [{ emoji: '👍', userId: 'bob' }, { emoji: '👍', userId: 'me' }] }).nativeElement as HTMLElement;
    expect(el.textContent).toContain('edited');
    expect(el.querySelector('.reply')?.textContent).toContain('original');
    expect(el.querySelectorAll('.rchip').length).toBe(1);
    expect(el.querySelector('.rchip')?.textContent).toContain('2');
  });

  it('renders image, document and shows retry for failed sends', () => {
    const a = { id: 'a1', fileName: 'p.png', fileUrl: '/api/attachments/a1', contentType: 'image/png', fileSize: 10 };
    const d = { id: 'a2', fileName: 'r.pdf', fileUrl: '/api/attachments/a2', contentType: 'application/pdf', fileSize: 2048 };
    const el = render({ attachments: [a, d], content: null }).nativeElement as HTMLElement;
    expect(el.querySelector('img.img')?.getAttribute('src')).toBe('/api/attachments/a1');
    expect(el.querySelector('.doc')?.getAttribute('href')).toBe('/api/attachments/a2?download=true');
    const failed = render({ failed: true }).nativeElement as HTMLElement;
    expect(failed.querySelector('.retry')).not.toBeNull();
  });
});
