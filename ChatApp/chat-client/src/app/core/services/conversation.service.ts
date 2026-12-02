import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { Conversation, ConversationRole, CreateGroupRequest } from '../models/models';
import { apiUrl } from '../util/http-utils';

@Injectable({ providedIn: 'root' })
export class ConversationService {
  private readonly http = inject(HttpClient);
  private readonly base = apiUrl('/api/conversations');

  list(): Observable<Conversation[]> { return this.http.get<Conversation[]>(this.base); }
  get(id: string): Observable<Conversation> { return this.http.get<Conversation>(`${this.base}/${id}`); }
  getOrCreatePrivate(userId: string): Observable<Conversation> { return this.http.post<Conversation>(`${this.base}/private/${userId}`, {}); }
  createGroup(request: CreateGroupRequest): Observable<Conversation> { return this.http.post<Conversation>(`${this.base}/group`, request); }
  rename(id: string, name: string): Observable<Conversation> { return this.http.put<Conversation>(`${this.base}/${id}`, { name }); }
  uploadPicture(id: string, file: File): Observable<Conversation> {
    const form = new FormData();
    form.append('file', file);
    return this.http.post<Conversation>(`${this.base}/${id}/picture`, form);
  }
  addMembers(id: string, userIds: string[]): Observable<Conversation> { return this.http.post<Conversation>(`${this.base}/${id}/members`, { userIds }); }
  removeMember(id: string, userId: string): Observable<void> { return this.http.delete<void>(`${this.base}/${id}/members/${userId}`); }
  leave(id: string): Observable<void> { return this.http.delete<void>(`${this.base}/${id}/members/me`); }
  setRole(id: string, userId: string, role: ConversationRole): Observable<Conversation> { return this.http.put<Conversation>(`${this.base}/${id}/members/${userId}/role`, { role }); }
  mute(id: string, isMuted: boolean): Observable<void> { return this.http.put<void>(`${this.base}/${id}/mute`, { isMuted }); }
  markRead(id: string, upToMessageId?: number): Observable<void> { return this.http.post<void>(`${this.base}/${id}/read`, { upToMessageId: upToMessageId ?? null }); }
}
