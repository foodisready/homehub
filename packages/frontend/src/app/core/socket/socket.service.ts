import { Injectable, OnDestroy, signal } from '@angular/core';
import { io, Socket } from 'socket.io-client';
import { AuthService } from '../auth/auth.service';
import type { VacuumRoom, VacuumStatus } from '../../shared/vacuum';

export interface DeviceStateEvent {
  id: number;
  alias: string;
  state: boolean;
  wattage: number | null;
}

export interface DeviceOnlineEvent {
  id: number;
  alias: string;
  online: boolean;
}

export interface DeviceOverrideEvent {
  id: number;
  overrideState: boolean | null;
  overrideUntil: string | null;
}

export interface SensorReadingEvent {
  id:           number;       // sensors.id
  sensorId:     string;       // sensors.sensor_id (the human key)
  rateM3h:      number;
  totalM3:      number | null;
  recordedAt:   string;
}

export interface SensorAlertEvent {
  id:           number;       // sensors.id
  sensorId:     string;
  eventId:      number;
  alertLevel:   number;
  rateM3h:      number;
}

@Injectable({ providedIn: 'root' })
export class SocketService implements OnDestroy {
  private socket: Socket | null = null;
  /** Counts each time the connection comes up, the first time included: listeners added before there was a socket can add themselves again. */
  readonly connects = signal(0);

  constructor(private auth: AuthService) {}

  connect(): void {
    if (this.socket?.connected) return;

    this.socket = io('/', {
      // auth callback: called before every connect/reconnect attempt
      // so it always uses the current (possibly refreshed) token
      auth: (cb) => cb({ token: this.auth.accessToken() ?? '' }),
      transports: ['websocket', 'polling'],
    });

    this.socket.on('connect', () => { console.log('[socket] connected'); this.connects.update((n) => n + 1); });
    this.socket.on('disconnect', () => console.log('[socket] disconnected'));
    this.socket.on('connect_error', (err) => {
      console.warn('[socket] error', err.message);
      // If auth failed, refresh the token then let socket.io auto-reconnect
      if (err.message === 'Invalid or expired token') {
        this.auth.refresh().subscribe({
          next: () => this.socket?.connect(),
          error: () => {},
        });
      }
    });
  }

  disconnect(): void {
    this.socket?.disconnect();
    this.socket = null;
  }

  /**
   * The connection came back after dropping, as it does when a phone sleeps
   * or switches networks. Events sent meanwhile were missed, so reload state.
   */
  onReconnect(callback: () => void): () => void {
    let first = !this.socket?.connected;
    const handler = () => { if (first) { first = false; return; } callback(); };
    this.socket?.on('connect', handler);
    return () => this.socket?.off('connect', handler);
  }

  onDeviceState(callback: (event: DeviceStateEvent) => void): () => void {
    this.socket?.on('device:state', callback);
    return () => this.socket?.off('device:state', callback);
  }

  /** A thermostat's temperatures, mode or running state changed: the same shape as GET /api/thermostats/:id. */
  onThermostatState(callback: (view: unknown) => void): () => void {
    this.socket?.on('thermostat:state', callback);
    return () => this.socket?.off('thermostat:state', callback);
  }

  /** The alarm's arm state or a sensor changed: the same shape as GET /api/alarm. */
  onAlarmState(callback: (view: unknown) => void): () => void {
    this.socket?.on('alarm:state', callback);
    return () => this.socket?.off('alarm:state', callback);
  }

  /** The shopping list or its trips changed, here or on another phone: load them again. */
  onShopping(callback: () => void): () => void {
    this.socket?.on('shopping:changed', callback);
    return () => this.socket?.off('shopping:changed', callback);
  }

  /** A weigh-in came from the bathroom scale, or one was claimed, deleted or a body profile changed: load them again. */
  onBodyChanged(callback: () => void): () => void {
    this.socket?.on('body:changed', callback);
    return () => this.socket?.off('body:changed', callback);
  }

  /** A motion sensor reported. */
  onMotion(callback: (event: { deviceId: number; occupied: boolean }) => void): () => void {
    this.socket?.on('motion', callback);
    return () => this.socket?.off('motion', callback);
  }

  /** A hand made a gesture over a wave sensor. */
  onWave(callback: (event: { sensorId: number; gesture: string; at: string }) => void): () => void {
    this.socket?.on('wave', callback);
    return () => this.socket?.off('wave', callback);
  }

  /** A camera snapshot was saved. */
  onCameraSnapshot(callback: (event: { id: number; deviceId: number | null; cameraName: string; trigger: string; takenAt: string }) => void): () => void {
    this.socket?.on('camera:snapshot', callback);
    return () => this.socket?.off('camera:snapshot', callback);
  }

  onDeviceOnline(callback: (event: DeviceOnlineEvent) => void): () => void {
    this.socket?.on('device:online', callback);
    return () => this.socket?.off('device:online', callback);
  }

  /** A light HomeHub has on started or stopped drawing no power. */
  onDeviceNoPower(callback: (event: { id: number; noPower: boolean }) => void): () => void {
    this.socket?.on('device:no-power', callback);
    return () => this.socket?.off('device:no-power', callback);
  }

  /** A robot vacuum's status changed: what it's doing, its battery, bin or a problem. */
  onVacuumStatus(callback: (event: { id: number; vacuum: VacuumStatus }) => void): () => void {
    this.socket?.on('vacuum:status', callback);
    return () => this.socket?.off('vacuum:status', callback);
  }

  /** A robot vacuum learned a room, or one was named or forgotten. */
  onVacuumRooms(callback: (event: { id: number; rooms: VacuumRoom[] }) => void): () => void {
    this.socket?.on('vacuum:rooms', callback);
    return () => this.socket?.off('vacuum:rooms', callback);
  }

  onDeviceOverride(callback: (event: DeviceOverrideEvent) => void): () => void {
    this.socket?.on('device:override', callback);
    return () => this.socket?.off('device:override', callback);
  }

  onSensorReading(callback: (event: SensorReadingEvent) => void): () => void {
    this.socket?.on('sensor:flow:reading', callback);
    return () => this.socket?.off('sensor:flow:reading', callback);
  }

  onSensorAlert(callback: (event: SensorAlertEvent) => void): () => void {
    this.socket?.on('sensor:flow:alert', callback);
    return () => this.socket?.off('sensor:flow:alert', callback);
  }

  ngOnDestroy(): void {
    this.disconnect();
  }
}
