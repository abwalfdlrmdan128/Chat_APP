import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { Message, PagedResult, ReadReceipt, SendMessageRequest } from '../models/models';
import { apiUrl } from '../util/http-utils';

export interface PageQuery { pageNumber?: number; pageSize?: number; beforeMessageId?: number | null; }

@Injectable({ providedIn: 'root' })
export class MessageService {
  private readonly http = inject(HttpClient);

  getPage(conversationId: string, q: PageQuery = {}): Observable<PagedResult<Message>> {
    let params = new HttpParams().set('pageNumber', q.pageNumber ?? 1).set('pageSize', q.pageSize ?? 30);
    if (q.beforeMessageId != null) params = params.set('beforeMessageId', q.beforeMessageId);
    return this.http.get<PagedResult<Message>>(apiUrl(`/api/conversations/${conversationId}/messages`), { params });
  }
  send(conversationId: string, request: SendMessageRequest): Observable<Message> {
    return this.http.post<Message>(apiUrl(`/api/conversations/${conversationId}/messages`), request);
  }
  edit(id: number, content: string): Observable<Message> { return this.http.put<Message>(apiUrl(`/api/messages/${id}`), { content }); }
  delete(id: number, forEveryone: boolean): Observable<void> {
    return this.http.delete<void>(apiUrl(`/api/messages/${id}`), { params: { forEveryone } });
  }
  markRead(id: number): Observable<void> { return this.http.post<void>(apiUrl(`/api/messages/${id}/read`), {}); }
  delivered(id: number): Observable<void> { return this.http.post<void>(apiUrl(`/api/messages/${id}/delivered`), {}); }
  react(id: number, emoji: string): Observable<Message> { return this.http.post<Message>(apiUrl(`/api/messages/${id}/reactions`), { emoji }); }
  receipts(id: number): Observable<ReadReceipt[]> { return this.http.get<ReadReceipt[]>(apiUrl(`/api/messages/${id}/receipts`)); }
}
