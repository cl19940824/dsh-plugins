window.__ModuleLoader__.load({
	id: "dsh-chat-autoscroll",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });

		// DSH 对话页智能吸底：流式输出（思考/结果）时，如果用户停在聊天滚动容器底部附近，
		// 就自动跟随最新内容；用户往上翻则不打断，读回底部后恢复跟随。
		//
		// 不依赖前端给聊天列表预留稳定类名——前端没有（类名都是 hash 过的）。
		// 这里在运行时检测「可滚动 + 内容在增长」的容器：凡是 scrollHeight 大于 clientHeight
		// 且 overflow 可滚动的元素都收进候选集，流式追加时逐个吸底（只吸「当前在底部」的那个）。
		//
		// 两条硬约束（都是 bug 修复，别删）：
		//   1) 文档级 / 应用外壳容器一律不进候选集。`html, body, #root` 以及任何包住
		//      `[class*="_frame"]` 的祖先都不算聊天区——否则一旦它们多出几像素可滚高度，
		//      吸底会把整页（含会话页头）钉到底部，视觉上就是「顶部被顶到窗口最上面且回不来」。
		//   2) flex 居中（justify-content/align-content: center）的滚动容器不碰。内核空会话
		//      （hero 阶段）用 `justify-content:center` + `overflow-y:auto`：内容一超高，溢出部分
		//      被排到滚动原点上方，scrollTop 永远滚不回去，吸底会把标题区永久挤出去。
		//
		// 另外补一层「根滚动锁」：html 上锁 overflow 掐断滚轮从内层滚动容器链式滚到文档的
		// 路径，并在文档真被滚动时把 scrollTop 归零。

		var STICK_GAP = 80;   // 距底部多少 px 内 = “停在底部”，开始跟随
		var NUDGE_MS = 150;   // 内容改动的去抖
		var RESCAN_MS = 3000; // 周期重扫（会话切换后新挂载的聊天滚动容器能被发现）
		var HOLD_MS = 700;    // 用户主动上翻后，这段时间内不许吸底

		var scrollers = new Set();
		var holds = new WeakMap(); // el -> 解禁时间戳（ms）
		var nudgeTimer = null;
		var guardInstalled = false;

		var frameEl = null; // 每轮重扫缓存一次，避免对每个元素跑 querySelector

		function isDocumentLevel(el) {
			if (typeof document === "undefined") return true;
			if (el === document.documentElement || el === document.body) return true;
			if (el === document.scrollingElement) return true;
			var root = document.getElementById("root");
			if (root && el === root) return true;
			// 包住整个应用外壳（frame）的祖先是布局骨架，不是聊天滚动区
			if (frameEl && el !== frameEl && el.contains(frameEl)) return true;
			return false;
		}

		function isScrollable(el) {
			var cs = getComputedStyle(el);
			var oy = cs.overflowY;
			if (!(oy === "auto" || oy === "scroll" || oy === "overlay")) return false;
			// 见文件头第 2 条：居中滚动容器吸底会把顶部挤到不可达区
			if (cs.justifyContent === "center" || cs.alignContent === "center") return false;
			return true;
		}

		function suspended(el) {
			var until = holds.get(el);
			return typeof until === "number" && until > Date.now();
		}

		function updateCandidates() {
			if (typeof document === "undefined") return;
			frameEl = document.querySelector('[class*="_frame"]');
			var all = document.querySelectorAll("*");
			for (var i = 0; i < all.length; i++) {
				var el = all[i];
				if (isDocumentLevel(el)) continue;
				if (el.scrollHeight > el.clientHeight + 4 && isScrollable(el)) {
					scrollers.add(el);
				}
			}
			// 清掉已脱离文档的容器（切换会话/关面板后）
			scrollers.forEach(function (el) {
				if (el.isConnected === false) scrollers.delete(el);
			});
		}

		// 对每个「当前停在底部附近」的滚动容器，吸附到最底。用 rAF 折叠渲染帧。
		function nudge() {
			requestAnimationFrame(function () {
				scrollers.forEach(function (el) {
					if (el.isConnected !== true) return;
					if (suspended(el)) return;
					if (el.scrollHeight - el.scrollTop - el.clientHeight < STICK_GAP) {
						el.scrollTop = el.scrollHeight;
					}
				});
			});
		}

		function scheduleNudge() {
			if (nudgeTimer !== null) return;
			nudgeTimer = setTimeout(function () {
				nudgeTimer = null;
				nudge();
			}, NUDGE_MS);
		}

		// ---------- 根滚动锁 ----------
		function releaseRootScroll() {
			var se = document.scrollingElement;
			if (se && se.scrollTop !== 0) se.scrollTop = 0;
		}

		function installGuard() {
			if (guardInstalled || typeof document === "undefined") return;
			guardInstalled = true;

			// 1) 掐断「内层滚动容器到底 → 链式滚到文档」这条路：DSH 外壳是 100vh，文档本身
			//    不需要滚动位置。html 上锁 overflow 才是根治，overscroll-behavior 只做加固。
			try {
				var tag = document.createElement("style");
				tag.setAttribute("data-dsh-autoscroll", "");
				tag.textContent =
					"html{overflow:hidden !important;overscroll-behavior:none !important}body{overscroll-behavior:none !important}";
				(document.head || document.documentElement).appendChild(tag);
			} catch (e) {
				/* 忽略：没有 head 时下面的 scroll 归零仍然兜底 */
			}

			// 2) 文档真的被滚了就立刻归零（DSH 外壳是 100vh，文档本身不该有滚动位置）
			document.addEventListener(
				"scroll",
				function (e) {
					var t = e.target;
					if (t === document || t === document.documentElement || t === document.scrollingElement || t === document.body) {
						releaseRootScroll();
					}
				},
				true
			);

			// 3) 用户往上翻：暂停该容器一段时间的吸底，避免刚往回滚就被拽回底部
			document.addEventListener(
				"wheel",
				function (e) {
					if (!e.deltaY || e.deltaY > 0) return;
					var el = e.target;
					while (el && el !== document.body) {
						if (scrollers.has(el)) {
							holds.set(el, Date.now() + HOLD_MS);
							break;
						}
						el = el.parentElement;
					}
				},
				{ passive: true, capture: true }
			);
		}

		var started = false;
		function start() {
			if (started) return;
			started = true;
			if (typeof document === "undefined" || typeof MutationObserver === "undefined") return;
			installGuard();
			updateCandidates();
			new MutationObserver(scheduleNudge).observe(document.body, {
				childList: true,
				characterData: true,
				subtree: true
			});
			setInterval(function () {
				updateCandidates();
				nudge();
			}, RESCAN_MS);
		}

		function apply() {
			if (typeof document === "undefined") return;
			start();
		}

		if (typeof document !== "undefined") {
			if (document.readyState === "loading") {
				document.addEventListener("DOMContentLoaded", start);
			} else {
				start();
			}
		}

		exports.apply = apply;
		exports.inject = [];
		return module.exports;
	}
});
