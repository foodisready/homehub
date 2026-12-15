import { Server, type Socket } from 'socket.io';
import { type Server as HttpServer } from 'http';
import { verifyAccessToken } from '../auth/auth.service';
import { logger } from '../logger';
import { homeOnlyRefusal, mayUseFrom } from '../auth/home-only';
import { atHome, whereFrom, type Where } from '../auth/where';

let _io: Server | null = null;

export function initSocket(httpServer: HttpServer): Server {
  _io = new Server(httpServer, {
    cors: {
      origin:      process.env.CORS_ORIGIN || 'http://localhost:4200',
      credentials: true,
    },
  });

  // Require valid JWT on connection
  _io.use((socket: Socket, next) => {
    const token = socket.handshake.auth?.token as string | undefined;
    if (!token) return next(new Error('Authentication required'));
    let userId: number;
    try {
      userId = Number(verifyAccessToken(token).sub);
    } catch {
      return next(new Error('Invalid or expired token'));
    }
    // "Home Wi-Fi only": no live updates away from home either.
    const where = whereFrom(socket.handshake.address, socket.handshake.headers);
    if (!mayUseFrom(userId, where)) return next(new Error(homeOnlyRefusal().error));
    socket.data.userId = userId;
    socket.data.where = where;
    next();
  });

  _io.on('connection', (socket: Socket) => {
    logger.debug({ id: socket.id }, 'Socket connected');
    socket.on('disconnect', () => logger.debug({ id: socket.id }, 'Socket disconnected'));
  });

  logger.info('Socket.io initialized');
  return _io;
}

export function getIo(): Server {
  if (!_io) throw new Error('Socket.io not initialized — call initSocket() first');
  return _io;
}

/** A thermostat's temperatures, mode or running state changed. `view` is what GET /api/thermostats/:id returns. */
export function emitThermostatState(view: object): void {
  _io?.emit('thermostat:state', view);
}

/** The alarm's arm state or a sensor changed: the same shape as GET /api/alarm. */
export function emitAlarmState(view: object): void {
  _io?.emit('alarm:state', view);
}

/** The shopping list or its trips changed: the Shopping page loads them again (family/shopping.ts). */
export function emitShopping(): void {
  _io?.emit('shopping:changed');
}

/** A weigh-in arrived, or a profile or weigh-in changed: the Body page loads again (body/body.ts). */
export function emitBody(): void {
  _io?.emit('body:changed');
}

type StateListener =(deviceId: number, change: { state?: boolean; online?: boolean }) => void;
const stateListeners = new Set<StateListener>();

/** Also told whenever open pages are told a device's on/off or online changed (the Matter bridge). */
export function onDeviceChange(listener: StateListener): () => void {
  stateListeners.add(listener);
  return () => stateListeners.delete(listener);
}

function tell(deviceId: number, change: { state?: boolean; online?: boolean }): void {
  for (const l of stateListeners) {
    try { l(deviceId, change); } catch { /* a listener's problem isn't the caller's */ }
  }
}

export function emitDeviceState(
  deviceId: number,
  alias: string,
  state: boolean,
  wattage: number | null,
): void {
  _io?.emit('device:state', { id: deviceId, alias, state, wattage });
  tell(deviceId, { state });
}

/** A motion sensor reported, so a light's turn-off time may have moved. */
export function emitMotion(deviceId: number, occupied: boolean): void {
  _io?.emit('motion', { deviceId, occupied });
}

/** A hand made a gesture over a wave sensor: the Sensors page shows it as it happens. */
export function emitWave(sensorId: number, gesture: string, at: string): void {
  _io?.emit('wave', { sensorId, gesture, at });
}

/** A camera snapshot was saved (motion or manual). */
export function emitCameraSnapshot(snapshot: { id: number; deviceId: number | null; cameraName: string; trigger: string; takenAt: string }): void {
  _io?.emit('camera:snapshot', snapshot);
}

export function emitDeviceOverride(
  deviceId: number,
  overrideState: boolean | null,
  overrideUntil: string | null,
): void {
  _io?.emit('device:override', { id: deviceId, overrideState, overrideUntil });
}

/**
 * A light HomeHub has on is drawing no power, so something past the switch,
 * like a wall switch on the same circuit, has cut it. Sent when that starts or stops.
 */
export function emitDeviceNoPower(deviceId: number, noPower: boolean): void {
  _io?.emit('device:no-power', { id: deviceId, noPower });
}

export function emitDeviceEnergy(
  deviceId: number,
  alias: string,
  wattage: number | null,
  voltage: number | null,
  current: number | null,
): void {
  _io?.emit('device:energy', { id: deviceId, alias, wattage, voltage, current });
}

export function emitDeviceOnline(deviceId: number, alias: string, online: boolean): void {
  _io?.emit('device:online', { id: deviceId, alias, online });
  tell(deviceId, { online });
}

export function emitSensorReading(
  sensorRowId:  number,
  sensorKey:    string,
  rateM3h:      number,
  totalM3:      number | null,
  recordedAt:   string,
): void {
  _io?.emit('sensor:flow:reading', { id: sensorRowId, sensorId: sensorKey, rateM3h, totalM3, recordedAt });
}

export function emitSensorAlert(
  sensorRowId:  number,
  sensorKey:    string,
  eventId:      number,
  alertLevel:   number,
  rateM3h:      number,
): void {
  _io?.emit('sensor:flow:alert', { id: sensorRowId, sensorId: sensorKey, eventId, alertLevel, rateM3h });
}

/** A robot vacuum learned a room, or one was named: the device's rooms as the device list has them. */
export function emitVacuumRooms(deviceId: number, rooms: object[]): void {
  _io?.emit('vacuum:rooms', { id: deviceId, rooms });
}

/** A robot vacuum's status changed: what it's doing, its battery, bin or a problem. */
export function emitVacuumStatus(deviceId: number, vacuum: object): void {
  _io?.emit('vacuum:status', { id: deviceId, vacuum });
}

/**
 * Closes this person's live updates that aren't at home, when an admin ticks "Home Wi-Fi only": a
 * connection is otherwise only checked when it opens.
 */
export function disconnectAway(userId: number): number {
  if (!_io) return 0;
  let closed = 0;
  for (const socket of _io.of('/').sockets.values()) {
    if (socket.data.userId === userId && !atHome(socket.data.where as Where)) { socket.disconnect(true); closed++; }
  }
  return closed;
}
