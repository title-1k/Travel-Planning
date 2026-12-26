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
    "revision": "a51a687460b4c8fe4dacc21965cbfa44"
  }, {
    "url": "icon.svg",
    "revision": "d8d8a32d2774f92b9f54f2a450fcda5c"
  }, {
    "url": "apple-touch-icon.png",
    "revision": "16d89ad6b096181ccfc36ec254fbc8e6"
  }, {
    "url": "assets/vendor-react-C5PgOgTn.js",
    "revision": null
  }, {
    "url": "assets/vendor-maps-B2UdZBbg.js",
    "revision": null
  }, {
    "url": "assets/vendor-icons-DfpRNkuu.js",
    "revision": null
  }, {
    "url": "assets/vendor-firebase-firestore-D_-_4IEC.js",
    "revision": null
  }, {
    "url": "assets/vendor-firebase-core-Bxt_pAtv.js",
    "revision": null
  }, {
    "url": "assets/vendor-firebase-auth-C56v8rWx.js",
    "revision": null
  }, {
    "url": "assets/useAutocompleteSuggestions-f0LMxY2V.js",
    "revision": null
  }, {
    "url": "assets/travelMeta-IbncRsLs.js",
    "revision": null
  }, {
    "url": "assets/stopHighlight-C3gv3dki.js",
    "revision": null
  }, {
    "url": "assets/rolldown-runtime-BLXQ4ufn.js",
    "revision": null
  }, {
    "url": "assets/index-DVaxPX0V.js",
    "revision": null
  }, {
    "url": "assets/index-CkUbeybv.css",
    "revision": null
  }, {
    "url": "assets/imageUtils-QKcC5cAH.js",
    "revision": null
  }, {
    "url": "assets/firebase-BHcL1lNM.js",
    "revision": null
  }, {
    "url": "assets/currency-BDfh083O.js",
    "revision": null
  }, {
    "url": "assets/WishlistView-BPvCx4Ip.js",
    "revision": null
  }, {
    "url": "assets/TripPdfSheet-DgAAoQ-x.js",
    "revision": null
  }, {
    "url": "assets/TripModal-Cd6iMJjI.js",
    "revision": null
  }, {
    "url": "assets/TravelModal-CKupyWqj.js",
    "revision": null
  }, {
    "url": "assets/TransportView-BZ59tqbA.js",
    "revision": null
  }, {
    "url": "assets/StopModal-Du9wvqCH.js",
    "revision": null
  }, {
    "url": "assets/ShareTripModal-ClRmfaT1.js",
    "revision": null
  }, {
    "url": "assets/SettingsModal-DziXj1RT.js",
    "revision": null
  }, {
    "url": "assets/IosWheelPicker-BCUcw7yK.js",
    "revision": null
  }, {
    "url": "assets/HotelView-wyKBmeeT.js",
    "revision": null
  }, {
    "url": "assets/ExpenseSplitEditor-Cy7CyF__.js",
    "revision": null
  }, {
    "url": "assets/DayMapView-16ECDH7W.js",
    "revision": null
  }, {
    "url": "assets/ChecklistView-Cvf82TTi.js",
    "revision": null
  }, {
    "url": "assets/CalendarDatePicker-CRJqgau8.js",
    "revision": null
  }, {
    "url": "assets/BudgetView-DWDgLG_2.js",
    "revision": null
  }, {
    "url": "assets/AuthenticatedApp-wostvAyR.js",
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
  workbox.registerRoute(/\/assets\/trip_cover_.*\.webp$/i, new workbox.CacheFirst({
    "cacheName": "trip-cover-images-cache",
    plugins: [new workbox.ExpirationPlugin({
      maxEntries: 10,
      maxAgeSeconds: 31536000
    }), new workbox.CacheableResponsePlugin({
      statuses: [0, 200]
    })]
  }), 'GET');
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
