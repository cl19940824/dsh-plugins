window.__ModuleLoader__.load({
	id: "dsh-scroll-diag",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });

		// 临时诊断：每 400ms 采一次「页头及其所有祖先」的滚动/布局状态，变化了才上报。
		// 目的是在页头被顶上去的那一刻，抓出到底是哪一个盒子 scrollTop 不为 0。
		// 定位完即删。

		var API = "/api/scroll-diag";
		var TICK = 400;
		var MAX_QUEUE = 400;

		var queue = [];
		var lastSig = "";
		var lastHeaderTop = null;
		var flushTimer = null;

		function cls(el) {
			var c = typeof el.className === "string" ? el.className : "";
			return c.split(/\s+/).filter(Boolean).slice(0, 3).join(".");
		}

		function box(el) {
			if (!el) return null;
			var cs = getComputedStyle(el);
			return {
				n: el.tagName.toLowerCase() + "." + cls(el),
				st: Math.round(el.scrollTop),
				sh: el.scrollHeight,
				ch: el.clientHeight,
				oy: cs.overflowY,
				pt: Math.round(parseFloat(cs.paddingTop) || 0),
				top: Math.round(el.getBoundingClientRect().top)
			};
		}

		function headerEl() {
			return (
				document.querySelector('[class*="_header"]') ||
				document.querySelector("[data-conversation-header-corner]")
			);
		}

		// body 里多出来的那 15px 到底是谁贡献的：逐个孩子量一遍。
		function bodyChildren() {
			var out = [];
			var kids = document.body ? document.body.children : [];
			for (var i = 0; i < kids.length && i < 20; i++) {
				var el = kids[i];
				var r = el.getBoundingClientRect();
				var cs = getComputedStyle(el);
				out.push({
					n: el.tagName.toLowerCase() + (el.id ? "#" + el.id : "") + "." + cls(el),
					h: Math.round(r.height),
					top: Math.round(r.top),
					bottom: Math.round(r.bottom),
					pos: cs.position,
					disp: cs.display,
					mt: cs.marginTop,
					mb: cs.marginBottom,
					nodes: el.childNodes.length,
					html: (el.innerHTML || "").length
				});
			}
			return out;
		}

		function snap(tag, extra) {
			var se = document.scrollingElement;
			var head = headerEl();
			var chain = [];
			var node = head;
			var guard = 0;
			while (node && node !== document.body && guard++ < 12) {
				node = node.parentElement;
				if (!node) break;
				var b = box(node);
				// 只保留「有滚动能力或有位移」的那几层，压缩体积
				if (b.st !== 0 || b.sh > b.ch + 1) chain.push(b);
			}
			return {
				t: Math.round(performance.now()),
				tag: tag,
				at: new Date().toISOString().slice(11, 23),
				vp: [window.innerWidth, window.innerHeight],
				dpr: window.devicePixelRatio,
				htmlAttrs: {
					platform: document.documentElement.dataset.platform || "",
					fullscreen: document.documentElement.dataset.fullscreen || "",
					tb: document.documentElement.dataset.windowsTitlebar || ""
				},
				winY: Math.round(window.scrollY),
				docST: se ? Math.round(se.scrollTop) : -1,
				header: head
					? { top: Math.round(head.getBoundingClientRect().top), h: Math.round(head.getBoundingClientRect().height) }
					: null,
				sb: box(document.querySelector("[data-conversation-scroll]")),
				frame: box(document.querySelector('[class*="_frame"]')),
				center: box(document.querySelector('[class*="_centerCol"]')),
				side: box(document.querySelector('[class*="_sidebarCol"]')),
				ancestorsOfHeader: chain,
				bodyKids: bodyChildren(),
				extra: extra || null
			};
		}

		function sig(s) {
			return [s.winY, s.docST, s.header && s.header.top, s.sb && s.sb.st, s.frame && s.frame.st, s.center && s.center.st]
				.concat((s.ancestorsOfHeader || []).map(function (b) { return b.n + ":" + b.st; }))
				.join("|");
		}

		function enqueue(s) {
			var k = sig(s);
			if (k === lastSig) return;
			lastSig = k;
			queue.push(s);
			if (queue.length > MAX_QUEUE) queue.shift();
			scheduleFlush();
		}

		function scheduleFlush() {
			if (flushTimer !== null) return;
			flushTimer = setTimeout(flush, 1200);
		}

		function flush() {
			flushTimer = null;
			if (queue.length === 0) return;
			var batch = queue.splice(0, queue.length);
			try {
				fetch(API, {
					method: "POST",
					headers: { "content-type": "application/json" },
					body: JSON.stringify(batch),
					cache: "no-store"
				}).catch(function () {});
			} catch (e) {
				/* ignore */
			}
		}

		function tick() {
			var s = snap("tick");
			if (s.header && lastHeaderTop !== null && s.header.top !== lastHeaderTop) {
				s.extra = { movedFrom: lastHeaderTop, movedTo: s.header.top };
				s.tag = "header-moved";
			}
			if (s.header) lastHeaderTop = s.header.top;
			enqueue(s);
		}

		function onWheel(e) {
			var s = snap("wheel", {
				deltaY: Math.round(e.deltaY),
				target: e.target && e.target.tagName ? e.target.tagName.toLowerCase() + "." + cls(e.target) : ""
			});
			enqueue(s);
		}

		// 顺带把「文档级滚动」锁死：诊断只想知道 body 里到底多了哪 15px，
		// 至于能不能被滚，直接掐断。验证有效后再把这段挪进正式插件。
		function lockDocument() {
			var tag = document.createElement("style");
			tag.dataset.plugin = "dsh-scroll-diag";
			tag.textContent =
				"html{overflow:hidden !important}body{overflow:hidden !important}";
			document.head.appendChild(tag);
			window.addEventListener(
				"scroll",
				function () {
					var se = document.scrollingElement;
					if (se && se.scrollTop !== 0) se.scrollTop = 0;
				},
				{ capture: true, passive: true }
			);
		}

		var started = false;
		function start() {
			if (started || typeof document === "undefined") return;
			started = true;
			lockDocument();
			window.addEventListener("wheel", onWheel, { capture: true, passive: true });
			window.addEventListener("scroll", function () { enqueue(snap("scroll")); }, { capture: true, passive: true });
			setInterval(tick, TICK);
			tick();
			// 页面卸载前尽量把尾巴送出去
			window.addEventListener("pagehide", function () { try { flush(); } catch (e) {} });
			enqueue(snap("boot"));
		}

		const inject = [];
		function apply(ctx) {
			if (typeof window === "undefined") return;
			start();
			if (ctx && typeof ctx.effect === "function") {
				ctx.effect(function () {
					window.removeEventListener("wheel", onWheel, true);
				}, "dsh-scroll-diag: stop");
			}
		}

		exports.apply = apply;
		exports.inject = inject;
		return module.exports;
	}
});
