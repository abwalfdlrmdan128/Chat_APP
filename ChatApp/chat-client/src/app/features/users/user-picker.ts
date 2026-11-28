import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, input, model, output, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable, toSignal } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { catchError, debounceTime, distinctUntilChanged, of, switchMap, tap } from 'rxjs';
import { UserSummary } from '../../core/models/models';
import { UserService } from '../../core/services/user.service';
import { Avatar } from '../../shared/components/avatar';

/**
 * Searchable user list. Empty query = paged directory (GET /api/users); 2+ chars = GET /api/users/search.
 * multiple=false: emits `picked` on click. multiple=true: maintains the two-way `selected` model.
 */
@Component({
  selector: 'app-user-picker',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Avatar, MatIconModule, MatButtonModule, MatCheckboxModule, MatProgressSpinnerModule],
  template: `
    <div class="search">
      <span class="material-icons">search</span>
      <input type="search" placeholder="Search people by name or user name" [value]="query()" (input)="query.set($any($event.target).value)" aria-label="Search users" />
    </div>
    <div class="list" role="list">
      @if (loading() && users().length === 0) {
        @for (i of [1, 2, 3, 4]; track i) { <div class="row"><div class="skeleton circle"></div><div class="skeleton line"></div></div> }
      } @else if (error()) {
        <div class="state">Could not load users. <button mat-button type="button" (click)="reload()">Retry</button></div>
      } @else if (users().length === 0) {
        <div class="state">{{ query().trim().length >= 2 ? 'No users found.' : query().trim().length === 1 ? 'Type at least 2 characters.' : 'No other users yet.' }}</div>
      } @else {
        @for (u of users(); track u.id) {
          <button type="button" class="row" role="listitem" (click)="click(u)">
            @if (multiple()) { <mat-checkbox [checked]="isSelected(u)" tabindex="-1" (click)="$event.preventDefault()" /> }
            <app-avatar [name]="u.displayName" [src]="u.profilePicture" [size]="40" [online]="u.isOnline" />
            <span class="meta"><span class="name">{{ u.displayName }}</span><span class="sub">&#64;{{ u.userName }}</span></span>
          </button>
        }
        @if (hasMore() && query().trim().length < 2) {
          <button mat-button type="button" class="more" (click)="loadMore()" [disabled]="loading()">Load more</button>
        }
      }
    </div>
  `,
  styles: `
    :host { display: flex; flex-direction: column; min-height: 0; }
    .search { display: flex; align-items: center; gap: 8px; background: var(--panel); border-radius: 8px; padding: 0 12px; height: 40px; margin-bottom: 8px; }
    .search input { flex: 1; border: 0; background: none; outline: none; font: inherit; }
    .search .material-icons { color: var(--text-2); font-size: 20px; }
    .list { overflow-y: auto; min-height: 120px; max-height: 340px; }
    .row { display: flex; align-items: center; gap: 12px; width: 100%; padding: 8px 4px; border: 0; background: none; text-align: left; cursor: pointer; border-radius: 8px; font: inherit; }
    .row:hover { background: var(--panel); }
    .meta { display: flex; flex-direction: column; min-width: 0; }
    .name { font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .sub { color: var(--text-2); font-size: 13px; }
    .state { padding: 24px 8px; text-align: center; color: var(--text-2); }
    .circle { width: 40px; height: 40px; border-radius: 50%; }
    .line { height: 14px; width: 55%; }
    .more { align-self: center; }
  `,
})
export class UserPicker {
  private readonly api = inject(UserService);
  private readonly destroyRef = inject(DestroyRef);

  readonly excludeIds = input<string[]>([]);
  readonly multiple = input(false);
  readonly selected = model<UserSummary[]>([]);
  readonly picked = output<UserSummary>();

  readonly query = signal('');
  readonly loading = signal(false);
  readonly error = signal(false);
  readonly hasMore = signal(false);
  private readonly directory = signal<UserSummary[]>([]);
  private page = 1;

  private readonly found = toSignal(
    toObservable(this.query).pipe(
      debounceTime(300), distinctUntilChanged(),
      switchMap((q) => {
        const t = q.trim();
        if (t.length < 2) return of(null);
        this.loading.set(true); this.error.set(false);
        return this.api.search(t).pipe(catchError(() => { this.error.set(true); return of([] as UserSummary[]); }), tap(() => this.loading.set(false)));
      }),
    ),
    { initialValue: null },
  );

  readonly users = computed(() => {
    const list = this.found() ?? (this.query().trim().length < 2 ? this.directory() : []);
    const ex = new Set(this.excludeIds());
    return list.filter((u) => !ex.has(u.id));
  });

  constructor() { this.reload(); }

  reload() { this.page = 1; this.directory.set([]); this.fetch(); }
  loadMore() { this.page++; this.fetch(); }

  private fetch() {
    this.loading.set(true); this.error.set(false);
    this.api.list(this.page, 20).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => { this.directory.update((d) => [...d, ...r.items]); this.hasMore.set(r.hasMore); this.loading.set(false); },
      error: () => { this.error.set(true); this.loading.set(false); },
    });
  }

  isSelected(u: UserSummary) { return this.selected().some((x) => x.id === u.id); }

  click(u: UserSummary) {
    if (!this.multiple()) { this.picked.emit(u); return; }
    this.selected.update((s) => (s.some((x) => x.id === u.id) ? s.filter((x) => x.id !== u.id) : [...s, u]));
  }
}
