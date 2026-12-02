import { Routes } from '@angular/router';
import { authGuard, guestGuard } from './core/guards/auth.guards';

export const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'chat' },
  { path: 'login', canActivate: [guestGuard], title: 'Sign in', loadComponent: () => import('./features/auth/login').then((m) => m.Login) },
  { path: 'register', canActivate: [guestGuard], title: 'Create account', loadComponent: () => import('./features/auth/register').then((m) => m.Register) },
  {
    path: 'chat',
    canActivate: [authGuard],
    loadComponent: () => import('./features/chat/chat-shell').then((m) => m.ChatShell),
    children: [
      { path: '', pathMatch: 'full', loadComponent: () => import('./features/chat/chat-home').then((m) => m.ChatHome) },
      { path: ':conversationId', loadComponent: () => import('./features/chat/chat-window').then((m) => m.ChatWindow) },
    ],
  },
  { path: '**', redirectTo: 'chat' },
];
