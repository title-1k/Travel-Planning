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
    "revision": "c6e81fede65316407adccd09c7097429"
  }, {
    "url": "pwa-512x512.png",
    "revision": "a3950116114ef3e6a3815885bd660967"
  }, {
    "url": "pwa-192x192.png",
    "revision": "a4a34519be5d40c5eb3e1cb3c0c66e88"
  }, {
    "url": "index.html",
    "revision": "bd55d8c65ad52c550002affb9c794dc2"
  }, {
    "url": "icon.svg",
    "revision": "b1b0675376b2b44b41e5147293df2478"
  }, {
    "url": "apple-touch-icon.png",
    "revision": "16d89ad6b096181ccfc36ec254fbc8e6"
  }, {
    "url": "assets/user-plus-DRbIR_xL.js",
    "revision": null
  }, {
    "url": "assets/trip_cover_kyoto_1796547800321-BLPgEUpo.jpg",
    "revision": null
  }, {
    "url": "assets/trip_cover_coast_1796547802053-ClPNpU-f.jpg",
    "revision": null
  }, {
    "url": "assets/trip_cover_city_1796547802459-C8nJHyCS.jpg",
    "revision": null
  }, {
    "url": "assets/trip_cover_alpine_1796547802325-B1yFRtpy.jpg",
    "revision": null
  }, {
    "url": "assets/ticket-DFt_lhMx.js",
    "revision": null
  }, {
    "url": "assets/minus-C46yHsff.js",
    "revision": null
  }, {
    "url": "assets/link-2-BHDa79FK.js",
    "revision": null
  }, {
    "url": "assets/index-vPOPUPr2.css",
    "revision": null
  }, {
    "url": "assets/index-DzKmlp_8.js",
    "revision": null
  }, {
    "url": "assets/currency-D9ztHrsd.js",
    "revision": null
  }, {
    "url": "assets/camera-CoE4qwPq.js",
    "revision": null
  }, {
    "url": "assets/arrow-right-B5eOqYXz.js",
    "revision": null
  }, {
    "url": "assets/TripPdfSheet-BWy82f3f.js",
    "revision": null
  }, {
    "url": "assets/TripModal-CB6Fqks2.js",
    "revision": null
  }, {
    "url": "assets/TravelModal-_G-WpQ39.js",
    "revision": null
  }, {
    "url": "assets/TransportView-0uM-7Wyh.js",
    "revision": null
  }, {
    "url": "assets/StopModal-COcA54TE.js",
    "revision": null
  }, {
    "url": "assets/ShareTripModal-C9vLwH2d.js",
    "revision": null
  }, {
    "url": "assets/SettingsModal-6LWlC8AJ.js",
    "revision": null
  }, {
    "url": "assets/IosWheelPicker-Cqwk7l72.js",
    "revision": null
  }, {
    "url": "assets/HotelView-CyqLcQm-.js",
    "revision": null
  }, {
    "url": "assets/ExpenseSplitEditor-B663dRgm.js",
    "revision": null
  }, {
    "url": "assets/DayMapView-B6aCmT4q.js",
    "revision": null
  }, {
    "url": "assets/BudgetView-Nf4lNfH0.js",
    "revision": null
  }, {
    "url": "apple-touch-icon.png",
    "revision": "16d89ad6b096181ccfc36ec254fbc8e6"
  }, {
    "url": "icon.svg",
    "revision": "b1b0675376b2b44b41e5147293df2478"
  }, {
    "url": "pwa-192x192.png",
    "revision": "a4a34519be5d40c5eb3e1cb3c0c66e88"
  }, {
    "url": "pwa-512x512.png",
    "revision": "a3950116114ef3e6a3815885bd660967"
  }, {
    "url": "pwa-maskable-512x512.png",
    "revision": "c6e81fede65316407adccd09c7097429"
  }, {
    "url": "manifest.webmanifest",
    "revision": "c71848cc17fac9dc8839b932ec2c2e02"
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
      maxEntries: 20,
      maxAgeSeconds: 31536000
    }), new workbox.CacheableResponsePlugin({
      statuses: [0, 200]
    })]
  }), 'GET');

}));
