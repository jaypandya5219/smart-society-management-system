let ioInstance = null;

export function setIo(io) {
  ioInstance = io;
}

export function emitUser(userId, event, payload) {
  if (ioInstance) ioInstance.to(`user:${userId}`).emit(event, payload);
}

export function emitSociety(societyId, event, payload) {
  if (ioInstance) ioInstance.to(`society:${societyId}`).emit(event, payload);
}
