/*
 * Release tracker: lists a GitHub repository's releases, live from the GitHub API.
 *
 * Usage, in any page (reStructuredText):
 *
 *   .. raw:: html
 *
 *      <div class="release-tracker" data-repo="owner/repo"></div>
 *
 * Optional attributes:
 *   data-primary-asset  regex picking the main download (default: first asset)
 *   data-asset-labels   JSON {"regex": "label"} for friendly asset names
 *
 * Responses are cached in localStorage for 10 minutes, so visitors stay well under GitHub's
 * 60 requests/hour limit for unauthenticated calls. If GitHub can't be reached, the last cached
 * copy is shown, or else a link to the releases page.
 */
(function () {
  "use strict";

  var CACHE_MS = 10 * 60 * 1000;

  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (k === "text") node.textContent = attrs[k];
        else if (k === "html") node.innerHTML = attrs[k]; // only GitHub's sanitized body_html
        else if (k === "class") node.className = attrs[k];
        else node.setAttribute(k, attrs[k]);
      });
    }
    (children || []).forEach(function (c) { if (c) node.appendChild(c); });
    return node;
  }

  function formatBytes(n) {
    if (n < 1024) return n + " B";
    if (n < 1024 * 1024) return (n / 1024).toFixed(1) + " KB";
    return (n / 1024 / 1024).toFixed(1) + " MB";
  }

  function formatDate(iso) {
    return new Date(iso).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
  }

  function plural(n, word) {
    return n.toLocaleString() + " " + word + (n === 1 ? "" : "s");
  }

  /** stable, prerelease or nightly */
  function channelOf(release) {
    if (/nightly/i.test(release.tag_name)) return "nightly";
    return release.prerelease ? "prerelease" : "stable";
  }

  function downloadsOf(release) {
    return release.assets.reduce(function (sum, a) { return sum + a.download_count; }, 0);
  }

  function loadReleases(repo) {
    var key = "release-tracker:" + repo;
    var cached = null;
    try { cached = JSON.parse(localStorage.getItem(key)); } catch (e) { /* ignore */ }
    if (cached && Date.now() - cached.time < CACHE_MS) return Promise.resolve(cached.data);

    return fetch("https://api.github.com/repos/" + repo + "/releases?per_page=50", {
      headers: { Accept: "application/vnd.github.html+json" } // adds body_html, rendered and sanitized by GitHub
    }).then(function (res) {
      if (!res.ok) throw new Error("GitHub answered " + res.status);
      return res.json();
    }).then(function (data) {
      data = data.filter(function (r) { return !r.draft; });
      try { localStorage.setItem(key, JSON.stringify({ time: Date.now(), data: data })); } catch (e) { /* full */ }
      return data;
    }).catch(function (err) {
      if (cached) return cached.data; // stale beats nothing
      throw err;
    });
  }

  function assetLabel(asset, labels) {
    for (var pattern in labels) {
      if (new RegExp(pattern, "i").test(asset.name)) return labels[pattern];
    }
    return asset.name;
  }

  /** In the order of data-asset-labels (most important first), then anything unlabelled by name. */
  function sortAssets(assets, labels) {
    var patterns = Object.keys(labels);
    function rank(a) {
      for (var i = 0; i < patterns.length; i++) if (new RegExp(patterns[i], "i").test(a.name)) return i;
      return patterns.length;
    }
    return assets.slice().sort(function (a, b) { return rank(a) - rank(b) || a.name.localeCompare(b.name); });
  }

  function badge(text, kind) {
    return el("span", { class: "rt-badge rt-badge-" + kind, text: text });
  }

  function assetRow(asset, labels) {
    var label = assetLabel(asset, labels);
    return el("li", { class: "rt-asset" }, [
      el("a", { href: asset.browser_download_url, class: "rt-asset-name" }, [
        el("span", { class: "rt-asset-label", text: label }),
        label !== asset.name ? el("span", { class: "rt-asset-file", text: asset.name }) : null
      ]),
      el("span", { class: "rt-asset-meta", text: formatBytes(asset.size) + " · " + plural(asset.download_count, "download") })
    ]);
  }

  function latestCard(release, primaryPattern, labels, totalDownloads) {
    var primary = release.assets.find(function (a) { return primaryPattern && new RegExp(primaryPattern, "i").test(a.name); })
      || release.assets[0];
    var buttons = el("div", { class: "rt-buttons" }, []);
    if (primary) {
      buttons.appendChild(el("a", { class: "rt-button rt-button-primary", href: primary.browser_download_url }, [
        el("span", { text: "Download " + release.tag_name }),
        el("small", { text: assetLabel(primary, labels) + " · " + formatBytes(primary.size) })
      ]));
    }
    buttons.appendChild(el("a", { class: "rt-button", href: release.html_url, text: "Release page" }));

    return el("div", { class: "rt-latest" }, [
      el("div", { class: "rt-latest-head" }, [
        el("div", {}, [
          el("div", { class: "rt-eyebrow", text: "Latest stable release" }),
          el("div", { class: "rt-latest-version", text: release.name || release.tag_name }),
          el("div", { class: "rt-muted", text: "Released " + formatDate(release.published_at) })
        ]),
        el("div", { class: "rt-stat" }, [
          el("div", { class: "rt-stat-number", text: totalDownloads.toLocaleString() }),
          el("div", { class: "rt-muted", text: "total downloads" })
        ])
      ]),
      buttons
    ]);
  }

  function releaseEntry(release, isLatest, labels) {
    var channel = channelOf(release);
    var badges = el("span", { class: "rt-badges" }, [
      isLatest ? badge("Latest", "latest") : null,
      channel === "nightly" ? badge("Nightly", "nightly") : channel === "prerelease" ? badge("Pre-release", "pre") : null
    ]);
    var notes = el("details", { class: "rt-notes" }, [
      el("summary", { text: "Release notes" }),
      el("div", { class: "rt-notes-body", html: release.body_html || "<p>No notes.</p>" })
    ]);
    if (isLatest) notes.open = true;

    return el("li", { class: "rt-release rt-channel-" + channel, "data-channel": channel }, [
      el("div", { class: "rt-release-head" }, [
        el("a", { class: "rt-release-tag", href: release.html_url, text: release.name || release.tag_name }),
        badges,
        el("span", { class: "rt-muted rt-release-date", text: formatDate(release.published_at) + " · " + plural(downloadsOf(release), "download") })
      ]),
      release.assets.length
        ? el("ul", { class: "rt-assets" }, sortAssets(release.assets, labels).map(function (a) { return assetRow(a, labels); }))
        : null,
      notes
    ]);
  }

  function filterBar(list, counts) {
    var bar = el("div", { class: "rt-filters", role: "group", "aria-label": "Filter releases" }, []);
    var options = [["all", "All"], ["stable", "Stable"], ["prerelease", "Pre-releases"], ["nightly", "Nightly"]];
    options.forEach(function (opt) {
      if (opt[0] !== "all" && !counts[opt[0]]) return;
      var b = el("button", { type: "button", class: "rt-filter", "data-filter": opt[0], "aria-pressed": opt[0] === "all" ? "true" : "false" }, [
        el("span", { text: opt[1] }),
        el("span", { class: "rt-filter-count", text: String(opt[0] === "all" ? counts.all : counts[opt[0]]) })
      ]);
      b.addEventListener("click", function () {
        bar.querySelectorAll(".rt-filter").forEach(function (x) { x.setAttribute("aria-pressed", x === b ? "true" : "false"); });
        list.querySelectorAll(".rt-release").forEach(function (item) {
          item.hidden = opt[0] !== "all" && item.getAttribute("data-channel") !== opt[0];
        });
      });
      bar.appendChild(b);
    });
    return bar;
  }

  function render(root, releases) {
    var repo = root.getAttribute("data-repo");
    var labels = {};
    try { labels = JSON.parse(root.getAttribute("data-asset-labels") || "{}"); } catch (e) { /* ignore */ }
    var primaryPattern = root.getAttribute("data-primary-asset");

    root.textContent = "";
    if (!releases.length) {
      root.appendChild(el("p", { class: "rt-muted", text: "No releases yet." }));
      return;
    }
    // Newest first, as GitHub returns them; the nightly is re-published constantly, so sort by date
    releases.sort(function (a, b) { return new Date(b.published_at) - new Date(a.published_at); });
    var latest = releases.find(function (r) { return channelOf(r) === "stable"; });
    var total = releases.reduce(function (sum, r) { return sum + downloadsOf(r); }, 0);

    if (latest) root.appendChild(latestCard(latest, primaryPattern, labels, total));

    var counts = { all: releases.length, stable: 0, prerelease: 0, nightly: 0 };
    releases.forEach(function (r) { counts[channelOf(r)]++; });

    var list = el("ul", { class: "rt-list" }, releases.map(function (r) { return releaseEntry(r, r === latest, labels); }));
    root.appendChild(el("div", { class: "rt-toolbar" }, [
      el("h3", { class: "rt-heading", text: "All releases" }),
      filterBar(list, counts)
    ]));
    root.appendChild(list);
    root.appendChild(el("p", { class: "rt-muted rt-footer" }, [
      document.createTextNode("Live from "),
      el("a", { href: "https://github.com/" + repo + "/releases", text: "github.com/" + repo + "/releases" }),
      document.createTextNode(".")
    ]));
  }

  function init(root) {
    var repo = root.getAttribute("data-repo");
    if (!repo) return;
    root.appendChild(el("p", { class: "rt-muted", text: "Loading releases…" }));
    loadReleases(repo).then(function (data) { render(root, data); }).catch(function (err) {
      root.textContent = "";
      root.appendChild(el("p", { class: "rt-error" }, [
        document.createTextNode("Couldn't load releases (" + err.message + "). See them on "),
        el("a", { href: "https://github.com/" + repo + "/releases", text: "GitHub" }),
        document.createTextNode(".")
      ]));
    });
  }

  function start() {
    document.querySelectorAll(".release-tracker").forEach(init);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
