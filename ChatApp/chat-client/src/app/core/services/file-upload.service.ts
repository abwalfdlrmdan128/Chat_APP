import { HttpClient, HttpEventType } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, filter, map } from 'rxjs';
import { environment } from '../../../environments/environment';
import { Attachment } from '../models/models';
import { apiUrl } from '../util/http-utils';

export interface UploadProgress { progress: number; attachment?: Attachment; }

@Injectable({ providedIn: 'root' })
export class FileUploadService {
  private readonly http = inject(HttpClient);

  /** Client-side limits mirror the server (the server remains the authority). */
  static readonly MaxBytes = 25 * 1024 * 1024;
  static readonly Accept = '.jpg,.jpeg,.png,.gif,.webp,.mp4,.webm,.mov,.mp3,.wav,.ogg,.m4a,.pdf,.txt,.csv,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.zip';

  upload(conversationId: string, file: File): Observable<UploadProgress> {
    const form = new FormData();
    form.append('conversationId', conversationId);
    form.append('file', file, file.name);
    return this.http.post<Attachment>(apiUrl('/api/attachments'), form, { reportProgress: true, observe: 'events' }).pipe(
      filter((e) => e.type === HttpEventType.UploadProgress || e.type === HttpEventType.Response),
      map((e): UploadProgress => {
        if (e.type === HttpEventType.Response) return { progress: 100, attachment: e.body as Attachment };
        const p = e.type === HttpEventType.UploadProgress && e.total ? Math.round((100 * e.loaded) / e.total) : 0;
        return { progress: p };
      }),
    );
  }

  /** URL used by <img>/<video>/<audio>/links. The cookie authorizes it. */
  url(a: Attachment, download = false): string {
    return `${environment.apiBase}${a.fileUrl}${download ? '?download=true' : ''}`;
  }

  validate(file: File): string | null {
    if (file.size === 0) return `"${file.name}" is empty.`;
    if (file.size > FileUploadService.MaxBytes) return `"${file.name}" is larger than 25 MB.`;
    const ext = '.' + (file.name.split('.').pop() ?? '').toLowerCase();
    if (!FileUploadService.Accept.split(',').includes(ext)) return `"${file.name}": this file type is not allowed.`;
    return null;
  }
}
