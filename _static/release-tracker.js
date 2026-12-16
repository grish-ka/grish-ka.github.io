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

  var CACHE_MS = 5 * 60 * 1000;

  // GitHub allows 60 unauthenticated API requests an hour per visitor's IP, and every request counts,
  // even a "304 Not Modified". Automatic checks stop when fewer than this many are left.
  var RESERVE = 10;
  var rateRemaining = null; // from X-RateLimit-Remaining on the last response, null until known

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

  function cacheKey(path) {
    return "release-tracker:" + path;
  }

  /** When a path was last fetched from GitHub (ms since epoch), or 0 if never. */
  function fetchedAt(path) {
    try {
      var cached = JSON.parse(localStorage.getItem(cacheKey(path)));
      return cached ? cached.time : 0;
    } catch (e) {
      return 0;
    }
  }

  /** Forgets a cached path, so the next load fetches it again. */
  function forget(path) {
    try { localStorage.removeItem(cacheKey(path)); } catch (e) { /* ignore */ }
  }

  /**
   * GET a GitHub API path, cached in localStorage for CACHE_MS; on failure falls back to a stale copy.
   * With {@code force}, skips the cache and asks GitHub.
   */
  function loadCached(path, transform, force) {
    var key = cacheKey(path);
    var cached = null;
    try { cached = JSON.parse(localStorage.getItem(key)); } catch (e) { /* ignore */ }
    if (!force && cached && Date.now() - cached.time < CACHE_MS) return Promise.resolve(cached.data);

    return fetch("https://api.github.com/" + path, {
      headers: { Accept: "application/vnd.github.html+json" } // adds body_html, rendered and sanitized by GitHub
    }).then(function (res) {
      var left = parseInt(res.headers.get("X-RateLimit-Remaining"), 10);
      if (!isNaN(left)) rateRemaining = left;
      if (!res.ok) throw new Error("GitHub answered " + res.status);
      return res.json();
    }).then(function (data) {
      if (transform) data = transform(data);
      try { localStorage.setItem(key, JSON.stringify({ time: Date.now(), data: data })); } catch (e) { /* full */ }
      return data;
    }).catch(function (err) {
      if (cached) return cached.data; // stale beats nothing
      throw err;
    });
  }

  function releasesPath(repo) {
    return "repos/" + repo + "/releases?per_page=50";
  }

  function commitsPath(repo) {
    return "repos/" + repo + "/commits?per_page=10";
  }

  function loadReleases(repo, force) {
    return loadCached(releasesPath(repo), function (data) {
      return data.filter(function (r) { return !r.draft; }).map(function (r) {
        // Keep only what the pages use, so the cache stays small
        return {
          name: r.name, tag_name: r.tag_name, prerelease: r.prerelease, html_url: r.html_url,
          published_at: r.published_at, created_at: r.created_at, target_commitish: r.target_commitish,
          body_html: r.body_html,
          author: r.author ? { login: r.author.login, avatar_url: r.author.avatar_url, html_url: r.author.html_url } : null,
          assets: r.assets.map(function (a) {
            return { name: a.name, size: a.size, download_count: a.download_count, browser_download_url: a.browser_download_url, updated_at: a.updated_at };
          })
        };
      });
    }, force);
  }

  function loadRepo(repo) {
    return loadCached("repos/" + repo, function (r) {
      return { full_name: r.full_name, description: r.description, html_url: r.html_url, stargazers_count: r.stargazers_count, language: r.language };
    });
  }

  function sortByDate(releases) {
    return releases.slice().sort(function (a, b) { return new Date(b.published_at) - new Date(a.published_at); });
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

  /* ------------------------------------------------------------------------------------------
   * Release browser: every project's builds on one page.
   *
   *   <div class="release-browser" data-projects='[
   *     {"repo": "owner/repo", "name": "Shown name", "featured": true, "labels": {"regex": "label"}}, ...]'></div>
   *
   * Top: project picker (featured projects as buttons, the rest in a dropdown).
   * Left: that project's builds, filterable by channel. Main: the selected build, laid out like a
   * GitHub release. The address keeps the selection: #/<project name>/<tag>.
   * ------------------------------------------------------------------------------------------ */

  var ICON_TAG = '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path fill="currentColor" d="M1 7.775V2.75C1 1.784 1.784 1 2.75 1h5.025c.464 0 .91.184 1.238.513l6.25 6.25a1.75 1.75 0 0 1 0 2.474l-5.026 5.026a1.75 1.75 0 0 1-2.474 0l-6.25-6.25A1.752 1.752 0 0 1 1 7.775Zm1.5 0c0 .066.026.13.073.177l6.25 6.25a.25.25 0 0 0 .354 0l5.025-5.025a.25.25 0 0 0 0-.354l-6.25-6.25a.25.25 0 0 0-.177-.073H2.75a.25.25 0 0 0-.25.25ZM6 5a1 1 0 1 1 0 2 1 1 0 0 1 0-2Z"/></svg>';
  var ICON_BRANCH = '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path fill="currentColor" d="M9.5 3.25a2.25 2.25 0 1 1 3 2.122V6A2.5 2.5 0 0 1 10 8.5H6a1 1 0 0 0-1 1v1.128a2.251 2.251 0 1 1-1.5 0V5.372a2.25 2.25 0 1 1 1.5 0v1.836A2.493 2.493 0 0 1 6 7h4a1 1 0 0 0 1-1v-.628A2.25 2.25 0 0 1 9.5 3.25Zm-6 0a.75.75 0 1 0 1.5 0 .75.75 0 0 0-1.5 0Zm8.25-.75a.75.75 0 1 0 0 1.5.75.75 0 0 0 0-1.5ZM4.25 12a.75.75 0 1 0 0 1.5.75.75 0 0 0 0-1.5Z"/></svg>';
  var ICON_PACKAGE = '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path fill="currentColor" d="m8.878.392 5.25 3.045c.54.314.872.89.872 1.514v6.098a1.75 1.75 0 0 1-.872 1.514l-5.25 3.045a1.75 1.75 0 0 1-1.756 0l-5.25-3.045A1.75 1.75 0 0 1 1 11.049V4.951c0-.624.332-1.201.872-1.514L7.122.392a1.75 1.75 0 0 1 1.756 0ZM7.875 1.69l-4.63 2.685L8 7.133l4.755-2.758-4.63-2.685a.248.248 0 0 0-.25 0ZM2.5 5.677v5.372c0 .09.047.171.125.216l4.625 2.683V8.432Zm6.25 8.271 4.625-2.683a.25.25 0 0 0 .125-.216V5.677L8.75 8.432Z"/></svg>';
  var ICON_ZIP = '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path fill="currentColor" d="M3.5 1.75v11.5c0 .09.048.173.126.217a.75.75 0 0 1-.752 1.298A1.748 1.748 0 0 1 2 13.25V1.75C2 .784 2.784 0 3.75 0h5.586c.464 0 .909.185 1.237.513l2.914 2.914c.329.328.513.773.513 1.237v8.586A1.75 1.75 0 0 1 12.25 15h-.5a.75.75 0 0 1 0-1.5h.5a.25.25 0 0 0 .25-.25V4.664a.25.25 0 0 0-.073-.177L9.513 1.573a.25.25 0 0 0-.177-.073H7.25a.75.75 0 0 1 0 1.5h-.5a.75.75 0 0 1 0-1.5h-3a.25.25 0 0 0-.25.25Zm3.75 8.75h.5c.966 0 1.75.784 1.75 1.75v3a.75.75 0 0 1-.75.75h-2.5a.75.75 0 0 1-.75-.75v-3c0-.966.784-1.75 1.75-1.75ZM6 5.25a.75.75 0 0 1 .75-.75h.5a.75.75 0 0 1 0 1.5h-.5A.75.75 0 0 1 6 5.25Zm.75 2.25h.5a.75.75 0 0 1 0 1.5h-.5a.75.75 0 0 1 0-1.5ZM8 6.75A.75.75 0 0 1 8.75 6h.5a.75.75 0 0 1 0 1.5h-.5A.75.75 0 0 1 8 6.75ZM8.75 3h.5a.75.75 0 0 1 0 1.5h-.5a.75.75 0 0 1 0-1.5ZM8 9.75A.75.75 0 0 1 8.75 9h.5a.75.75 0 0 1 0 1.5h-.5A.75.75 0 0 1 8 9.75Zm-1 2.5v2.25h1v-2.25a.25.25 0 0 0-.25-.25h-.5a.25.25 0 0 0-.25.25Z"/></svg>';

  function icon(svg, cls) {
    var span = el("span", { class: "rb-icon" + (cls ? " " + cls : "") });
    span.innerHTML = svg; // constant markup from this file
    return span;
  }

  function channelBadge(release, isLatest) {
    if (isLatest) return badge("Latest", "latest");
    var c = channelOf(release);
    return c === "nightly" ? badge("Nightly", "nightly") : c === "prerelease" ? badge("Pre-release", "pre") : null;
  }

  function formatDateTime(iso) {
    return new Date(iso).toLocaleString(undefined, { year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  }

  function timeAgo(iso) {
    var s = Math.max(0, (Date.now() - new Date(iso)) / 1000);
    var steps = [[60, "second"], [60, "minute"], [24, "hour"], [30, "day"], [12, "month"], [Infinity, "year"]];
    for (var i = 0; i < steps.length; i++) {
      if (s < steps[i][0]) return plural(Math.floor(s), steps[i][1]) + " ago";
      s /= steps[i][0];
    }
  }

  function slimCommit(c) {
    return {
      sha: c.sha, html_url: c.html_url,
      message: (c.commit.message || "").split("\n")[0],
      author: c.author ? c.author.login : (c.commit.author && c.commit.author.name) || "unknown",
      author_url: c.author ? c.author.html_url : null,
      date: c.commit.author ? c.commit.author.date : null
    };
  }

  function loadCommits(repo) {
    return loadCached(commitsPath(repo), function (data) { return data.map(slimCommit); });
  }

  /** Commits in head that aren't in base, newest first (at most 30 kept). */
  function loadCompare(repo, base, head) {
    return loadCached("repos/" + repo + "/compare/" + encodeURIComponent(base) + "..." + encodeURIComponent(head), function (d) {
      return { total: d.total_commits, html_url: d.html_url, commits: d.commits.slice(-30).reverse().map(slimCommit) };
    });
  }

  function commitList(commits, repo) {
    return el("ul", { class: "rb-commits" }, commits.map(function (c) {
      return el("li", { class: "rb-commit" }, [
        el("span", { class: "rb-commit-msg", text: c.message }),
        el("span", { class: "rb-commit-meta" }, [
          c.author_url ? el("a", { href: c.author_url, text: c.author }) : el("span", { text: c.author }),
          document.createTextNode(c.date ? " · " + timeAgo(c.date) + " · " : " · "),
          el("a", { class: "rb-sha", href: c.html_url, text: c.sha.slice(0, 7) })
        ])
      ]);
    }));
  }

  function section(title, children, extra) {
    return el("section", { class: "rb-section" }, [el("h3", { class: "rb-section-title" }, [el("span", { text: title }), extra || null])].concat(children));
  }

  /*
   * Release browser, laid out like a CI job page (Jenkins style):
   * top: project picker; left: tasks + Build History; main: the project's Status page
   * (last successful artifacts, recent changes, permalinks) or one build, GitHub-release style,
   * with the changes since the build before it. Address: #/<project> or #/<project>/<tag>.
   */
  function initBrowser(root) {
    var projects;
    try { projects = JSON.parse(root.getAttribute("data-projects")); } catch (e) { projects = []; }
    if (!projects.length) return;

    var state = { project: null, releases: [], numbers: null, repo: null, dataTime: 0, checking: false, filter: "all", tag: null, loadToken: 0, viewToken: 0 };
    var statusText = null; // the "Updated … ago" text in the project header

    var picker = el("div", { class: "rb-picker" }, []);
    var info = el("div", { class: "rb-project" }, []);
    var sidebar = el("nav", { class: "rb-sidebar", "aria-label": "Builds" }, []);
    var main = el("article", { class: "rb-main" }, []);
    root.textContent = "";
    root.appendChild(el("div", { class: "rb-header" }, [picker, info]));
    root.appendChild(el("div", { class: "rb-body" }, [sidebar, main]));

    // --- project picker ---
    var featured = projects.filter(function (p) { return p.featured; });
    var others = projects.filter(function (p) { return !p.featured; });
    var pills = featured.map(function (p) {
      var b = el("button", { type: "button", class: "rb-pill", text: p.name });
      b.addEventListener("click", function () { go(p.name, null); });
      b._project = p;
      picker.appendChild(b);
      return b;
    });
    var select = null;
    if (others.length) {
      select = el("select", { class: "rb-select", "aria-label": "More projects" }, [el("option", { value: "", text: "More projects…" })]
        .concat(others.map(function (p) { return el("option", { value: p.name, text: p.name }); })));
      select.addEventListener("change", function () { if (select.value) go(select.value, null); });
      picker.appendChild(select);
    }

    function findProject(name) {
      name = (name || "").toLowerCase();
      return projects.find(function (p) { return p.name.toLowerCase() === name; });
    }

    function hrefFor(tag) {
      return "#/" + encodeURIComponent(state.project.name) + (tag ? "/" + encodeURIComponent(tag) : "");
    }

    function go(projectName, tag) {
      var hash = "#/" + encodeURIComponent(projectName) + (tag ? "/" + encodeURIComponent(tag) : "");
      if (location.hash !== hash) location.hash = hash; else route();
    }

    function route() {
      var parts = location.hash.replace(/^#\/?/, "").split("/").map(decodeURIComponent);
      var project = findProject(parts[0]) || featured[0] || projects[0];
      var tag = parts[1] || null;
      if (project !== state.project) {
        state.project = project;
        state.tag = tag;
        state.filter = "all";
        showProject();
      } else {
        state.tag = tag;
        renderSidebar();
        renderMain();
      }
    }

    function showProject() {
      var p = state.project;
      var token = ++state.loadToken;
      pills.forEach(function (b) { b.setAttribute("aria-pressed", b._project === p ? "true" : "false"); });
      if (select) select.value = p.featured ? "" : p.name;
      info.textContent = "";
      statusText = null;
      state.numbers = null;
      state.checking = false;
      sidebar.textContent = "";
      main.textContent = "";
      main.appendChild(el("p", { class: "rt-muted", text: "Loading " + p.name + "…" }));

      Promise.all([loadReleases(p.repo), loadRepo(p.repo).catch(function () { return null; })]).then(function (res) {
        if (token !== state.loadToken) return;
        setReleases(res[0]);
        state.repo = res[1];
        renderInfo();
        renderSidebar();
        renderMain();
      }).catch(function (err) {
        if (token !== state.loadToken) return;
        main.textContent = "";
        main.appendChild(el("p", { class: "rt-error" }, [
          document.createTextNode("Couldn't load " + p.name + " (" + err.message + "). See it on "),
          el("a", { href: "https://github.com/" + p.repo + "/releases", text: "GitHub" }),
          document.createTextNode(".")
        ]));
      });
    }

    function num(r) { return "#" + state.numbers.get(r); }
    function latestOf(channel) { return state.releases.find(function (r) { return channelOf(r) === channel; }) || null; }
    function selectedRelease() {
      return state.tag ? state.releases.find(function (r) { return r.tag_name === state.tag; }) || null : null;
    }

    function setReleases(list) {
      state.releases = sortByDate(list);
      // Build numbers: oldest release is #1, like a CI job's build counter
      state.numbers = new Map();
      state.releases.slice().reverse().forEach(function (r, i) { state.numbers.set(r, i + 1); });
      state.dataTime = fetchedAt(releasesPath(state.project.repo)) || Date.now();
    }

    // --- keeping the open project up to date ---

    function updateStatus() {
      if (!statusText) return;
      var text;
      if (state.checking) {
        text = "Checking for new builds…";
      } else {
        var age = Date.now() - state.dataTime;
        text = "Updated " + (age < 60 * 1000 ? "just now" : timeAgo(new Date(state.dataTime).toISOString()));
        if (rateRemaining !== null && rateRemaining < RESERVE) text += " · automatic checks paused (GitHub's hourly limit)";
      }
      statusText.textContent = text;
    }

    /**
     * Fetches the open project's releases again (or, with {@code fromCache}, picks up what another
     * tab fetched) and redraws if anything changed. Automatic checks hold back near the rate limit;
     * the Refresh button always asks.
     */
    function refresh(manual, fromCache) {
      var p = state.project;
      if (!p || state.checking || !state.numbers) return;
      if (!manual && !fromCache && rateRemaining !== null && rateRemaining < RESERVE) {
        updateStatus();
        return;
      }
      var token = state.loadToken;
      state.checking = !fromCache;
      updateStatus();
      loadReleases(p.repo, !fromCache).then(function (list) {
        if (token !== state.loadToken) return;
        var before = JSON.stringify(state.releases);
        var newTime = fetchedAt(releasesPath(p.repo));
        if (JSON.stringify(sortByDate(list)) !== before) {
          forget(commitsPath(p.repo)); // a new build usually means new commits too
          setReleases(list);
          renderInfo();
          renderSidebar();
          renderMain();
        } else if (newTime) {
          state.dataTime = newTime;
        }
      }).catch(function () { /* keep showing what we have */ }).then(function () {
        if (token !== state.loadToken) return;
        state.checking = false;
        updateStatus();
      });
    }

    function tick() {
      if (document.hidden || !state.project || !state.numbers) return;
      var last = fetchedAt(releasesPath(state.project.repo));
      if (Date.now() - last >= CACHE_MS) refresh(false, false);   // due for a check
      else if (last > state.dataTime) refresh(false, true);      // another tab already checked
      else updateStatus();
    }

    function renderInfo() {
      var repo = state.repo;
      var p = state.project;
      var total = state.releases.reduce(function (s, r) { return s + downloadsOf(r); }, 0);
      info.textContent = "";
      info.appendChild(el("div", { class: "rb-project-title" }, [
        el("h2", { class: "rb-project-name", text: p.name }),
        el("a", { class: "rb-project-repo", href: "https://github.com/" + p.repo, text: p.repo })
      ]));
      if (repo && repo.description) info.appendChild(el("p", { class: "rb-project-desc", text: repo.description }));
      var stats = [plural(state.releases.length, "build"), plural(total, "download")];
      if (repo) stats.unshift("★ " + repo.stargazers_count.toLocaleString());
      if (repo && repo.language) stats.push(repo.language);
      info.appendChild(el("p", { class: "rt-muted rb-project-stats", text: stats.join(" · ") }));

      statusText = el("span", {});
      var refreshButton = el("button", { type: "button", class: "rb-refresh", text: "Refresh" });
      refreshButton.addEventListener("click", function () { refresh(true, false); });
      info.appendChild(el("p", { class: "rt-muted rb-updated", "aria-live": "polite" }, [statusText, refreshButton]));
      updateStatus();
    }

    // --- left: tasks + Build History ---
    function renderSidebar() {
      sidebar.textContent = "";
      var p = state.project;
      var current = selectedRelease();
      var latest = latestOf("stable");

      var tasks = el("ul", { class: "rb-tasks" }, [
        el("li", {}, [el("a", { class: "rb-task" + (current ? "" : " rb-task-current"), href: hrefFor(null), text: "Status" })]),
        el("li", {}, [el("a", { class: "rb-task", href: "https://github.com/" + p.repo + "/commits", text: "Changes ↗" })]),
        el("li", {}, [el("a", { class: "rb-task", href: "https://github.com/" + p.repo + "/releases", text: "GitHub releases ↗" })])
      ]);
      sidebar.appendChild(tasks);

      var counts = { all: state.releases.length, stable: 0, prerelease: 0, nightly: 0 };
      state.releases.forEach(function (r) { counts[channelOf(r)]++; });
      var filters = el("div", { class: "rb-filters", role: "group", "aria-label": "Filter builds" }, []);
      [["all", "All"], ["stable", "Stable"], ["prerelease", "Pre"], ["nightly", "Nightly"]].forEach(function (opt) {
        if (opt[0] !== "all" && !counts[opt[0]]) return;
        var b = el("button", { type: "button", class: "rt-filter", "aria-pressed": state.filter === opt[0] ? "true" : "false" }, [
          el("span", { text: opt[1] }), el("span", { class: "rt-filter-count", text: String(counts[opt[0]]) })
        ]);
        b.addEventListener("click", function () { state.filter = opt[0]; renderSidebar(); });
        filters.appendChild(b);
      });
      sidebar.appendChild(el("div", { class: "rb-sidebar-head" }, [el("div", { class: "rb-eyebrow", text: "Build History" }), filters]));

      var list = el("ul", { class: "rb-builds" }, []);
      state.releases.forEach(function (r) {
        if (state.filter !== "all" && channelOf(r) !== state.filter) return;
        var a = el("a", { class: "rb-build rb-dot-" + channelOf(r) + (r === current ? " rb-build-current" : ""), href: hrefFor(r.tag_name) }, [
          el("span", { class: "rb-build-name" }, [
            el("span", { class: "rb-build-num", text: num(r) }),
            el("span", { text: r.tag_name }),
            channelBadge(r, r === latest)
          ]),
          el("span", { class: "rb-build-date", text: formatDateTime(r.published_at) })
        ]);
        if (r === current) a.setAttribute("aria-current", "page");
        list.appendChild(el("li", {}, [a]));
      });
      if (!list.children.length) list.appendChild(el("li", { class: "rt-muted rb-empty", text: "No builds." }));
      sidebar.appendChild(list);
    }

    function assetsBox(r, withSource) {
      var p = state.project;
      var labels = p.labels || {};
      var rows = sortAssets(r.assets, labels).map(function (a) {
        var label = assetLabel(a, labels);
        return el("li", { class: "rb-asset" }, [
          el("a", { class: "rb-asset-link", href: a.browser_download_url }, [
            icon(ICON_PACKAGE),
            el("span", { class: "rb-asset-text" }, [
              el("span", { class: "rb-asset-name", text: a.name }),
              label !== a.name ? el("span", { class: "rb-asset-label", text: label }) : null
            ])
          ]),
          el("span", { class: "rb-asset-size", text: formatBytes(a.size) }),
          el("span", { class: "rb-asset-dl", text: plural(a.download_count, "download") }),
          el("span", { class: "rb-asset-date", text: formatDate(a.updated_at || r.published_at) })
        ]);
      });
      if (withSource) {
        ["zip", "tar.gz"].forEach(function (ext) {
          rows.push(el("li", { class: "rb-asset rb-asset-source" }, [
            el("a", { class: "rb-asset-link", href: "https://github.com/" + p.repo + "/archive/refs/tags/" + encodeURIComponent(r.tag_name) + "." + ext }, [
              icon(ICON_ZIP), el("span", { class: "rb-asset-text" }, [el("span", { class: "rb-asset-name", text: "Source code (" + ext + ")" })])
            ]),
            el("span", { class: "rb-asset-size" }), el("span", { class: "rb-asset-dl" }),
            el("span", { class: "rb-asset-date", text: formatDate(r.published_at) })
          ]));
        });
      }
      if (!rows.length) return el("p", { class: "rt-muted", text: "This build has no files." });
      return el("section", { class: "rb-assets" }, [
        el("div", { class: "rb-assets-head" }, [
          el("strong", { text: "Assets" }),
          el("span", { class: "rb-count", text: String(rows.length) }),
          el("span", { class: "rt-muted rb-assets-total", text: plural(downloadsOf(r), "download") })
        ]),
        el("ul", { class: "rb-asset-list" }, rows)
      ]);
    }

    /** Fills `box` with commits from an async loader; ignores results if the view changed meanwhile. */
    function fillAsync(box, promise, render) {
      var token = state.viewToken;
      box.appendChild(el("p", { class: "rt-muted", text: "Loading…" }));
      promise.then(function (data) {
        if (token !== state.viewToken) return;
        box.textContent = "";
        render(data);
      }).catch(function () {
        if (token !== state.viewToken) return;
        box.textContent = "";
        box.appendChild(el("p", { class: "rt-muted", text: "Couldn't load changes from GitHub right now." }));
      });
    }

    function renderMain() {
      state.viewToken++;
      main.textContent = "";
      if (!state.releases.length) {
        main.appendChild(el("p", { class: "rt-muted", text: state.project.name + " has no builds yet." }));
        return;
      }
      var r = selectedRelease();
      if (r) renderBuild(r); else renderStatus();
    }

    // --- Status: the job page ---
    function renderStatus() {
      var p = state.project;
      var stable = latestOf("stable") || state.releases[0];

      main.appendChild(el("header", { class: "rb-release-head" }, [
        el("h2", { class: "rb-release-title", text: "Project " + p.name }),
        el("div", { class: "rb-meta", text: "Last build " + num(state.releases[0]) + " (" + state.releases[0].tag_name + "), " + timeAgo(state.releases[0].published_at) })
      ]));

      main.appendChild(section("Last Successful Artifacts", [assetsBox(stable, false)],
        el("a", { class: "rb-section-link", href: hrefFor(stable.tag_name), text: num(stable) + " · " + stable.tag_name })));

      var changes = el("div", {}, []);
      main.appendChild(section("Recent Changes", [changes],
        el("a", { class: "rb-section-link", href: "https://github.com/" + p.repo + "/commits", text: "All commits ↗" })));
      fillAsync(changes, loadCommits(p.repo), function (commits) {
        changes.appendChild(commits.length ? commitList(commits, p.repo) : el("p", { class: "rt-muted", text: "No commits." }));
      });

      var links = [
        ["Last build", state.releases[0]],
        ["Last stable build", latestOf("stable")],
        ["Last pre-release build", latestOf("prerelease")],
        ["Last nightly build", latestOf("nightly")]
      ].filter(function (x) { return x[1]; });
      main.appendChild(section("Permalinks", [el("ul", { class: "rb-permalinks" }, links.map(function (x) {
        return el("li", {}, [
          el("a", { href: hrefFor(x[1].tag_name), text: x[0] + " (" + num(x[1]) + ", " + x[1].tag_name + ")" }),
          el("span", { class: "rt-muted", text: ", " + timeAgo(x[1].published_at) })
        ]);
      }))]));
    }

    // --- one build, GitHub-release style ---
    function renderBuild(r) {
      var p = state.project;
      var latest = latestOf("stable");
      var idx = state.releases.indexOf(r);
      // Changes are counted from the build before this one, skipping nightlies: their tag moves on every
      // push, so it usually sits on the same commit as the newest release and would show no changes.
      var prev = state.releases.slice(idx + 1).find(function (x) { return channelOf(x) !== "nightly"; }) || null;

      var meta = el("div", { class: "rb-meta" }, []);
      if (r.author) {
        meta.appendChild(el("a", { class: "rb-author", href: r.author.html_url }, [
          el("img", { src: r.author.avatar_url + "&s=40", alt: "", width: "20", height: "20" }),
          el("strong", { text: r.author.login })
        ]));
        meta.appendChild(document.createTextNode(" released this " + formatDateTime(r.published_at) + " (" + timeAgo(r.published_at) + ")"));
      } else {
        meta.appendChild(document.createTextNode("Released " + formatDateTime(r.published_at)));
      }

      var nav = el("div", { class: "rb-buildnav" }, [
        state.releases[idx + 1] ? el("a", { href: hrefFor(state.releases[idx + 1].tag_name), text: "← Previous build" }) : null,
        idx > 0 ? el("a", { href: hrefFor(state.releases[idx - 1].tag_name), text: "Next build →" }) : null
      ]);

      main.appendChild(el("header", { class: "rb-release-head" }, [
        el("div", { class: "rb-title-row" }, [
          el("span", { class: "rb-title-num", text: "Build " + num(r) }),
          el("h2", { class: "rb-release-title", text: r.name || r.tag_name }),
          channelBadge(r, r === latest)
        ]),
        meta,
        el("div", { class: "rb-refs" }, [
          el("a", { class: "rb-ref", href: "https://github.com/" + p.repo + "/tree/" + encodeURIComponent(r.tag_name) }, [icon(ICON_TAG), el("span", { text: r.tag_name })]),
          r.target_commitish ? el("span", { class: "rb-ref" }, [icon(ICON_BRANCH), el("span", { text: r.target_commitish.length === 40 ? r.target_commitish.slice(0, 7) : r.target_commitish })]) : null
        ]),
        nav
      ]));

      main.appendChild(el("div", { class: "rb-notes", html: r.body_html || "<p class=\"rt-muted\">No release notes.</p>" }));
      main.appendChild(assetsBox(r, true));

      var changes = el("div", {}, []);
      if (prev) {
        main.appendChild(section("Changes", [changes],
          el("span", { class: "rb-section-link rt-muted", text: "since " + num(prev) + " (" + prev.tag_name + ")" })));
        fillAsync(changes, loadCompare(p.repo, prev.tag_name, r.tag_name), function (cmp) {
          if (!cmp.commits.length) { changes.appendChild(el("p", { class: "rt-muted", text: "No changes." })); return; }
          changes.appendChild(commitList(cmp.commits, p.repo));
          if (cmp.total > cmp.commits.length) {
            changes.appendChild(el("p", { class: "rt-muted" }, [
              document.createTextNode("…and " + (cmp.total - cmp.commits.length) + " more. "),
              el("a", { href: cmp.html_url, text: "See all on GitHub" })
            ]));
          }
        });
      } else {
        main.appendChild(section("Changes", [el("p", { class: "rt-muted", text: "First build." })]));
      }

      main.appendChild(el("p", { class: "rt-muted rb-footer" }, [el("a", { href: r.html_url, text: "View " + r.tag_name + " on GitHub" })]));
    }

    window.addEventListener("hashchange", route);
    // Check for new builds every 5 minutes while the page is visible, and on coming back to it
    setInterval(tick, 30 * 1000);
    document.addEventListener("visibilitychange", tick);
    route();
  }

  function start() {
    document.querySelectorAll(".release-tracker").forEach(init);
    document.querySelectorAll(".release-browser").forEach(initBrowser);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
