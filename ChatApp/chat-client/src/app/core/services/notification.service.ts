import { Injectable, inject } from '@angular/core';
import { MatSnackBar } from '@angular/material/snack-bar';

@Injectable({ providedIn: 'root' })
export class NotificationService {
  private readonly snack = inject(MatSnackBar);
  success(message: string) { this.open(message, 'toast-success', 3000); }
  info(message: string) { this.open(message, 'toast-info', 3000); }
  error(message: string) { this.open(message, 'toast-error', 5000); }
  private open(message: string, cls: string, duration: number) {
    this.snack.open(message, 'OK', { duration, panelClass: [cls], horizontalPosition: 'center', verticalPosition: 'bottom' });
  }
}
