/**
 * Wrap Express 4 Router handlers so async rejections always flow to next(err).
 */
export function asyncHandler(fn) {
  return function wrapped(req, res, next) {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

export function wrapRouter(router) {
  const methods = ['get', 'post', 'put', 'patch', 'delete', 'all'];
  for (const method of methods) {
    const original = router[method].bind(router);
    router[method] = (path, ...handlers) => {
      const wrapped = handlers.map((h) => (typeof h === 'function' && h.length < 4 ? asyncHandler(h) : h));
      return original(path, ...wrapped);
    };
  }
  return router;
}
