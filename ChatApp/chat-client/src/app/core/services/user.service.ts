import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, tap } from 'rxjs';
import { CurrentUser, PagedResult, UpdateProfileRequest, UserProfile, UserSummary } from '../models/models';
import { apiUrl } from '../util/http-utils';
import { AuthService } from './auth.service';

@Injectable({ providedIn: 'root' })
export class UserService {
  private readonly http = inject(HttpClient);
  private readonly auth = inject(AuthService);

  list(pageNumber = 1, pageSize = 20): Observable<PagedResult<UserSummary>> {
    return this.http.get<PagedResult<UserSummary>>(apiUrl('/api/users'), { params: { pageNumber, pageSize } });
  }
  search(query: string): Observable<UserSummary[]> {
    return this.http.get<UserSummary[]>(apiUrl('/api/users/search'), { params: { query } });
  }
  get(id: string): Observable<UserProfile> {
    return this.http.get<UserProfile>(apiUrl(`/api/users/${id}`));
  }
  updateProfile(request: UpdateProfileRequest): Observable<CurrentUser> {
    return this.http.put<CurrentUser>(apiUrl('/api/users/profile'), request).pipe(tap((u) => this.auth.setUser(u)));
  }
  uploadProfilePicture(file: File): Observable<CurrentUser> {
    const form = new FormData();
    form.append('file', file);
    return this.http.post<CurrentUser>(apiUrl('/api/users/profile-picture'), form).pipe(tap((u) => this.auth.setUser(u)));
  }
}
