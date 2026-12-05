/**
 * Copyright 2018 Google Inc. All Rights Reserved.
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *     http://www.apache.org/licenses/LICENSE-2.0
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

// If the loader is already loaded, just stop.
if (!self.define) {
  let registry = {};

  // Used for `eval` and `importScripts` where we can't get script URL by other means.
  // In both cases, it's safe to use a global var because those functions are synchronous.
  let nextDefineUri;

  const singleRequire = (uri, parentUri) => {
    uri = new URL(uri + ".js", parentUri).href;
    return registry[uri] || (
      
        new Promise(resolve => {
          if ("document" in self) {
            const script = document.createElement("script");
            script.src = uri;
            script.onload = resolve;
            document.head.appendChild(script);
          } else {
            nextDefineUri = uri;
            importScripts(uri);
            resolve();
          }
        })
      
      .then(() => {
        let promise = registry[uri];
        if (!promise) {
          throw new Error(`Module ${uri} didn’t register its module`);
        }
        return promise;
      })
    );
  };

  self.define = (depsNames, factory) => {
    const uri = nextDefineUri || ("document" in self ? document.currentScript.src : "") || location.href;
    if (registry[uri]) {
      // Module is already loading or loaded.
      return;
    }
    let exports = {};
    const require = depUri => singleRequire(depUri, uri);
    const specialDeps = {
      module: { uri },
      exports,
      require
    };
    registry[uri] = Promise.all(depsNames.map(
      depName => specialDeps[depName] || require(depName)
    )).then(deps => {
      factory(...deps);
      return exports;
    });
  };
}
define(['./workbox-afac4cd2'], (function (workbox) { 'use strict';

  self.skipWaiting();
  workbox.clientsClaim();
  /**
   * The precacheAndRoute() method efficiently caches and responds to
   * requests for URLs in the manifest.
   * See https://goo.gl/S9QRab
   */
  workbox.precacheAndRoute([{
    "url": "registerSW.js",
    "revision": "402b66900e731ca748771b6fc5e7a068"
  }, {
    "url": "pwa-maskable-512x512.png",
    "revision": "2a4610f195f078147087201f1ede8d66"
  }, {
    "url": "pwa-512x512.png",
    "revision": "3ed38fb7b6d58844846cc3a39126a8fb"
  }, {
    "url": "pwa-192x192.png",
    "revision": "84cd280fb661351d5085e63c21a0c5fa"
  }, {
    "url": "index.html",
    "revision": "ced5b94ff0393e222b5e45e68ded6e0c"
  }, {
    "url": "icon.svg",
    "revision": "70bce06c34b878693f54d41dec4a100b"
  }, {
    "url": "apple-touch-icon.png",
    "revision": "551ff4ebf5fbf6bda82ded3581a17b74"
  }, {
    "url": "assets/three-IdmVUwWe.js",
    "revision": null
  }, {
    "url": "assets/map-data-lf3yZvyT.js",
    "revision": null
  }, {
    "url": "assets/index-XASuvWdY.css",
    "revision": null
  }, {
    "url": "assets/index-D14Wr6DX.js",
    "revision": null
  }, {
    "url": "assets/Vector3DScene-BSok1RWe.js",
    "revision": null
  }, {
    "url": "apple-touch-icon.png",
    "revision": "551ff4ebf5fbf6bda82ded3581a17b74"
  }, {
    "url": "icon.svg",
    "revision": "70bce06c34b878693f54d41dec4a100b"
  }, {
    "url": "pwa-192x192.png",
    "revision": "84cd280fb661351d5085e63c21a0c5fa"
  }, {
    "url": "pwa-512x512.png",
    "revision": "3ed38fb7b6d58844846cc3a39126a8fb"
  }, {
    "url": "pwa-maskable-512x512.png",
    "revision": "2a4610f195f078147087201f1ede8d66"
  }, {
    "url": "manifest.webmanifest",
    "revision": "f3f7397feb1fce653d4bcc0ded5538a9"
  }], {});
  workbox.cleanupOutdatedCaches();
  workbox.registerRoute(new workbox.NavigationRoute(workbox.createHandlerBoundToURL("index.html")));
  workbox.registerRoute(/^https:\/\/fonts\.googleapis\.com\/.*/i, new workbox.CacheFirst({
    "cacheName": "google-fonts-cache",
    plugins: [new workbox.ExpirationPlugin({
      maxEntries: 10,
      maxAgeSeconds: 31536000
    }), new workbox.CacheableResponsePlugin({
      statuses: [0, 200]
    })]
  }), 'GET');
  workbox.registerRoute(/^https:\/\/fonts\.gstatic\.com\/.*/i, new workbox.CacheFirst({
    "cacheName": "gstatic-fonts-cache",
    plugins: [new workbox.ExpirationPlugin({
      maxEntries: 10,
      maxAgeSeconds: 31536000
    }), new workbox.CacheableResponsePlugin({
      statuses: [0, 200]
    })]
  }), 'GET');

}));
