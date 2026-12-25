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
    "revision": "bc4429404e0d4fe1e6ccc9e01cc0baab"
  }, {
    "url": "icon.svg",
    "revision": "d8d8a32d2774f92b9f54f2a450fcda5c"
  }, {
    "url": "apple-touch-icon.png",
    "revision": "16d89ad6b096181ccfc36ec254fbc8e6"
  }, {
    "url": "assets/user-plus-BvbbhndV.js",
    "revision": null
  }, {
    "url": "assets/useAutocompleteSuggestions-D6aHOBJr.js",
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
    "url": "assets/ticket-Qq6GU3ps.js",
    "revision": null
  }, {
    "url": "assets/minus-COlrlHPZ.js",
    "revision": null
  }, {
    "url": "assets/link-2-BOMJJ9ez.js",
    "revision": null
  }, {
    "url": "assets/index-DcYnx0GM.css",
    "revision": null
  }, {
    "url": "assets/index-B4zvt2JL.js",
    "revision": null
  }, {
    "url": "assets/currency-D9ztHrsd.js",
    "revision": null
  }, {
    "url": "assets/camera-fqST9rlY.js",
    "revision": null
  }, {
    "url": "assets/arrow-right-CCTrQycp.js",
    "revision": null
  }, {
    "url": "assets/TripPdfSheet-DBO02umG.js",
    "revision": null
  }, {
    "url": "assets/TripModal-S33UOVbZ.js",
    "revision": null
  }, {
    "url": "assets/TravelModal-CPhfFCWb.js",
    "revision": null
  }, {
    "url": "assets/TransportView-CxkHJk4T.js",
    "revision": null
  }, {
    "url": "assets/StopModal-CK36OP3u.js",
    "revision": null
  }, {
    "url": "assets/ShareTripModal-BjqgLcNU.js",
    "revision": null
  }, {
    "url": "assets/SettingsModal-DHO4y56L.js",
    "revision": null
  }, {
    "url": "assets/IosWheelPicker-B9BEgoM1.js",
    "revision": null
  }, {
    "url": "assets/HotelView-B8eOOrBl.js",
    "revision": null
  }, {
    "url": "assets/ExpenseSplitEditor-CaBSHZlX.js",
    "revision": null
  }, {
    "url": "assets/DayMapView-C5N3l5TL.js",
    "revision": null
  }, {
    "url": "assets/CalendarDatePicker--Jc4TJ3B.js",
    "revision": null
  }, {
    "url": "assets/BudgetView-DO7rqdzQ.js",
    "revision": null
  }, {
    "url": "apple-touch-icon.png",
    "revision": "16d89ad6b096181ccfc36ec254fbc8e6"
  }, {
    "url": "icon.svg",
    "revision": "d8d8a32d2774f92b9f54f2a450fcda5c"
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
    "revision": "568807430d3266034ddd909fd20b0c25"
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
