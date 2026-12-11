// 外域请求守卫：在业务请求之前安装。
// 1) 计数所有资源请求（fetch / XHR / Image / 资源时序），按源分类；
// 2) 对非同源的 fetch / XHR / 图片地址直接拒绝（CSP 是最后一道硬边界）；
// 3) 暴露 stats() 供大屏 HUD 与懒加载调试套件、自动化核验读取「外域抓包归零」证据。

const SELF_ORIGIN = typeof location !== 'undefined' ? location.origin : 'http://127.0.0.1';

export function isSameOriginUrl(raw) {
  try {
    const u = new URL(raw, SELF_ORIGIN);
    if (u.protocol === 'data:' || u.protocol === 'blob:') return true;
    return u.origin === SELF_ORIGIN;
  } catch {
    return false;
  }
}

export function createNetGuard() {
  const stats = {
    installed: false,
    sameOrigin: 0,
    external: 0,
    blocked: 0,
    externalHosts: [],
    events: [],
  };
  const record = (kind, url, blocked = false) => {
    let host = '';
    try {
      const u = new URL(url, SELF_ORIGIN);
      host = u.host;
    } catch {
      host = String(url).slice(0, 60);
    }
    const external = !isSameOriginUrl(url);
    if (external) {
      stats.external += 1;
      if (host && !stats.externalHosts.includes(host)) stats.externalHosts.push(host);
      stats.events.push({ at: Date.now(), kind, url: String(url).slice(0, 160), host, blocked });
    } else {
      stats.sameOrigin += 1;
    }
    if (blocked) stats.blocked += 1;
  };

  function install() {
    if (stats.installed || typeof window === 'undefined') return stats;
    stats.installed = true;

    const originalFetch = window.fetch?.bind(window);
    if (originalFetch) {
      window.fetch = (input, init) => {
        const url = typeof input === 'string' ? input : input?.url ?? '';
        if (!isSameOriginUrl(url)) {
          record('fetch', url, true);
          return Promise.reject(new Error(`NET_GUARD_BLOCKED_EXTERNAL: ${url}`));
        }
        record('fetch', url);
        return originalFetch(input, init);
      };
    }

    const XHR = window.XMLHttpRequest;
    if (XHR && XHR.prototype) {
      const originalOpen = XHR.prototype.open;
      XHR.prototype.open = function open(method, url, ...rest) {
        if (!isSameOriginUrl(url)) {
          record('xhr', url, true);
          // 标记后在 send 时抛错，避免真正发起。
          this.__mallBlocked = String(url);
        } else {
          record('xhr', url);
        }
        return originalOpen.call(this, method, url, ...rest);
      };
      const originalSend = XHR.prototype.send;
      XHR.prototype.send = function send(...args) {
        if (this.__mallBlocked) {
          throw new Error(`NET_GUARD_BLOCKED_EXTERNAL: ${this.__mallBlocked}`);
        }
        return originalSend.apply(this, args);
      };
    }

    // 图片地址守卫：覆盖 Image 构造与 HTMLImageElement.src。
    try {
      const imgProto = window.HTMLImageElement?.prototype;
      if (imgProto) {
        const desc = Object.getOwnPropertyDescriptor(imgProto, 'src');
        if (desc && desc.set) {
          Object.defineProperty(imgProto, 'src', {
            configurable: true,
            enumerable: desc.enumerable,
            get: desc.get,
            set(value) {
              if (!isSameOriginUrl(value)) record('img', value, true);
              desc.set.call(this, value); // CSP 仍会阻断；这里仅留痕
            },
          });
        }
      }
    } catch {
      /* 某些环境不允许改写，CSP 兜底 */
    }

    // 资源时序：捕获 <img>/<link>/script 等实际资源加载结果。
    if (typeof PerformanceObserver !== 'undefined') {
      try {
        const po = new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) {
            if (entry.entryType === 'resource') record(`resource:${entry.initiatorType || '?'}`, entry.name);
          }
        });
        po.observe({ entryTypes: ['resource'] });
      } catch {
        /* ignore */
      }
    }

    window.addEventListener?.('error', (e) => {
      const target = e?.target;
      if (target && target !== window && target.src && !isSameOriginUrl(target.src)) {
        record('element-error', target.src);
      }
    }, true);

    return stats;
  }

  return { install, stats, isSameOriginUrl };
}

export const netGuard = createNetGuard();
