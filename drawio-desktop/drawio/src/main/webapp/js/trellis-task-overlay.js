/** Shared read-only task card presentation. Each graph owns its own view and live model. */
(function (root) {
    'use strict';
    const LINK_ATTR = 'linkedTo';
    const STRIP_PLACEHOLDERS = true;
    const DEBUG_VERTEX_LINKING_CONSOLE = false;

    function create(graph) {
        function vertexLinkLog() {
            if (!DEBUG_VERTEX_LINKING_CONSOLE) return;
            try { console.log.apply(console, arguments); } catch (_) { }
        }

        function getAttr(cell, key) {
            const v = cell && cell.value;
            return (v && v.getAttribute) ? v.getAttribute(key) : null;
        }

        function isKanbanCard(cell) {
            return !!cell && getAttr(cell, 'kanban_card') === '1';
        }

        function isKanbanBoard(cell) {
            return !!cell && (getAttr(cell, 'board_key') === 'KANBAN_BOARD');
        }

        function findKanbanBoardAncestor(cell) {
            const m = graph.getModel();
            let cur = cell;
            while (cur) {
                if (isKanbanBoard(cur)) return cur;
                cur = m.getParent(cur);
            }
            return null;
        }

        function compareTaskCardsByStartDate(a, b) {
            const aRange = getTaskDateRange(a);
            const bRange = getTaskDateRange(b);
            const aHasDate = !!aRange;
            const bHasDate = !!bRange;

            if (aHasDate !== bHasDate) return aHasDate ? -1 : 1;
            if (aHasDate && bHasDate && aRange.startDay !== bRange.startDay) return aRange.startDay - bRange.startDay;

            const aLabel = (getRawTextLabel(a) || getAttr(a, 'title') || a.id || '').toLowerCase();
            const bLabel = (getRawTextLabel(b) || getAttr(b, 'title') || b.id || '').toLowerCase();
            if (aLabel < bLabel) return -1;
            if (aLabel > bLabel) return 1;

            return String(a.id || '').localeCompare(String(b.id || ''));
        }

        function parseTaskOverlayDate(raw) {
            if (!raw) return null;
            const match = String(raw).trim().match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
            if (!match) return null;
            const year = Number(match[1]);
            const month = Number(match[2]);
            const day = Number(match[3]);
            if (!Number.isFinite(year) || !Number.isFinite(month) || !Number.isFinite(day)) return null;
            const utc = Date.UTC(year, month - 1, day);
            const date = new Date(utc);
            if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
            return {
                iso: match[0],
                date,
                dayNumber: Math.floor(utc / 86400000)
            };
        }

        function getTaskDateRange(card) {
            const start = parseTaskOverlayDate(getAttr(card, 'start'));
            if (!start) return null;
            const rawEnd = getAttr(card, 'end');
            const end = rawEnd ? parseTaskOverlayDate(rawEnd) : start;
            if (!end || end.dayNumber < start.dayNumber) return null;
            return {
                start,
                end,
                startDay: start.dayNumber,
                endDay: end.dayNumber,
                durationDays: end.dayNumber - start.dayNumber + 1
            };
        }

        function findLaneAncestor(cell) {
            const m = graph.getModel();
            let cur = cell ? m.getParent(cell) : null;
            while (cur) {
                if (getAttr(cur, 'lane_key')) return cur;
                cur = m.getParent(cur);
            }
            return null;
        }

        function getRawStyleValue(cell, key) {
            const s = (cell && cell.getStyle && cell.getStyle()) || '';
            const m = s.match(new RegExp('(?:^|;)' + key + '=([^;]*)'));
            return m ? m[1] : null;
        }

        function isRealColor(c) {
            if (!c) return false;
            const v = String(c).trim().toLowerCase();
            if (v === 'none' || v === 'default') return false;
            return true;
        }

        function getLaneColorForCard(card) {
            if (!isKanbanCard(card)) return null;
            const lane = findLaneAncestor(card);
            if (!lane) {
                vertexLinkLog('[ManualLinker] getLaneColorForCard: no lane for card',
                    card && card.id);
                return null;
            }

            const style = lane.getStyle ? lane.getStyle() : '';
            const laneFill = getRawStyleValue(lane, 'swimlaneFillColor');
            const laneFillColor = getRawStyleValue(lane, 'fillColor');
            const laneStroke = getRawStyleValue(lane, 'strokeColor');

            let picked = null;
            if (isRealColor(laneFill)) picked = laneFill;
            else if (isRealColor(laneFillColor)) picked = laneFillColor;
            else if (isRealColor(laneStroke)) picked = laneStroke;

            vertexLinkLog('[ManualLinker] getLaneColorForCard', {
                cardId: card && card.id,
                laneId: lane && lane.id,
                laneStyle: style,
                laneFill,
                laneFillColor,
                laneStroke,
                pickedColor: picked
            });

            return picked;
        }

        function decodeBasicEntities(s) {
            // minimal decode for common entities used in labels
            return s
                .replace(/&nbsp;/g, ' ')
                .replace(/&amp;/g, '&')
                .replace(/&lt;/g, '<')
                .replace(/&gt;/g, '>');
        }

        function stripHtmlAndPlaceholders(s) {
            // Remove HTML tags
            s = s.replace(/<[^>]*>/g, '');
            // Decode common entities
            s = decodeBasicEntities(s);
            // Optionally remove %placeholder% tokens
            if (STRIP_PLACEHOLDERS) s = s.replace(/%[^%]+%/g, '');
            // Normalize whitespace
            return s.replace(/\s+/g, ' ').trim();
        }

        function getRawTextLabel(cell) {
            if (!cell) return '';
            const v = cell.value;
            if (v == null) return '';

            if (typeof v === 'string') {
                return stripHtmlAndPlaceholders(v);
            }

            // XML <object> case
            if (v.getAttribute) {
                // Prefer explicit 'label' attribute if present
                const lbl = v.getAttribute('label');
                if (lbl != null && lbl !== '') return stripHtmlAndPlaceholders(lbl);
                // Fallback: textContent of the node subtree (plain text)
                let txt = '';
                try { txt = v.textContent || ''; } catch (_) { }
                return stripHtmlAndPlaceholders(txt);
            }

            // Fallback
            return stripHtmlAndPlaceholders(String(v));
        }

        function getCellCenter(cell) {
            if (!cell) return null;

            const view = graph.getView();
            const m = graph.getModel();

            // First try the cell itself
            let st = view.getState(cell);
            if (st && m.isVisible(cell)) {
                return {
                    x: st.x + st.width / 2,
                    y: st.y + st.height / 2,
                    w: st.width,
                    h: st.height
                };
            }

            // Fallback: if this is a Kanban task card that is currently hidden,
            // anchor overlays to its parent lane instead of dropping the link.
            if (isKanbanCard(cell)) {
                const lane = findLaneAncestor(cell);
                if (lane) {
                    const laneState = view.getState(lane);
                    if (laneState && m.isVisible(lane)) {
                        return {
                            x: laneState.x + laneState.width / 2,
                            y: laneState.y + laneState.height / 2,
                            w: laneState.width,
                            h: laneState.height
                        };
                    }
                }
            }

            // No usable geometry
            return null;
        }

        function sideToward(srcCenter, dstCenter) {
            const dx = dstCenter.x - srcCenter.x;
            const dy = dstCenter.y - srcCenter.y;
            if (Math.abs(dx) >= Math.abs(dy)) {
                return dx >= 0 ? 'right' : 'left';
            } else {
                return dy >= 0 ? 'bottom' : 'top';
            }
        }

        function anchorOnSide(center, side, t) {
            // center: {x, y, w, h}, side: 'left'|'right'|'top'|'bottom', t in [0,1]
            const c = center;
            const tt = Math.max(0, Math.min(1, t == null ? 0.5 : t));
            if (!c) return null;
            if (side === 'left') {
                return { x: c.x - c.w / 2, y: c.y - c.h / 2 + tt * c.h };
            }
            if (side === 'right') {
                return { x: c.x + c.w / 2, y: c.y - c.h / 2 + tt * c.h };
            }
            if (side === 'top') {
                return { x: c.x - c.w / 2 + tt * c.w, y: c.y - c.h / 2 };
            }
            if (side === 'bottom') {
                return { x: c.x - c.w / 2 + tt * c.w, y: c.y + c.h / 2 };
            }
            // Fallback: center
            return { x: c.x, y: c.y };
        }

        function mapStatusToKey(raw) {
            if (!raw) return null;
            raw = String(raw).trim().toUpperCase();

            if (raw.includes('UPCOMING')) {
                if (raw.includes('YEAR')) return 'UPCOMING_YEAR';
                if (raw.includes('MONTH')) return 'UPCOMING_MONTH';
                return 'UPCOMING_WEEK';
            }

            if (raw.includes('STAGED')) return 'TODO_STAGED';
            if (raw === 'TODO') return 'TODO';
            if (raw === 'DOING') return 'DOING';

            if (raw.includes('DONE')) {
                if (raw.includes('WEEK')) return 'DONE_WEEK';
                if (raw.includes('MONTH')) return 'DONE_MONTH';
                if (raw.includes('YEAR')) return 'DONE_YEAR';
                return 'DONE';
            }

            if (raw.includes('ARCHIVED')) return 'ARCHIVED';

            return raw;
        }

        function getLaneStatusKeyForTask(card) {
            if (!card) return null;
            const lane = findLaneAncestor(card);
            let laneRaw = lane ? getAttr(lane, 'lane_key') : null;

            if (laneRaw) {
                const key = String(laneRaw).trim().toUpperCase();
                vertexLinkLog('[LaneStatus] from lane_key', { cardId: card.id, laneId: lane && lane.id, laneRaw, key });
                return key || null;
            }

            const statusRaw = getAttr(card, 'status');
            const mapped = mapStatusToKey(statusRaw);
            vertexLinkLog('[LaneStatus] from status', { cardId: card.id, statusRaw, mapped });
            return mapped;
        }

        function isTilerGroup(cell) {
            return !!cell && getAttr(cell, 'tiler_group') === '1';
        }

        function dispatchYearFilterChangedForTaskOverlay(card, year) {
            try {
                window.dispatchEvent(new CustomEvent('yearFilterChanged', {
                    detail: { moduleCellId: null, taskCardId: card && card.id || null, year: year == null ? null : year }
                }));
            } catch (_) { }
        }

        function getLinkSet(cell) {
            if (!cell) return new Set();
            const val = cell.value;
            const raw = (val && val.getAttribute) ? val.getAttribute(LINK_ATTR) : null;
            if (!raw) return new Set();
            return new Set(String(raw).split(',').map(s => s.trim()).filter(Boolean));
        }

        return {
            vertexLinkLog, getAttr, isKanbanCard, findKanbanBoardAncestor,
            compareTaskCardsByStartDate, parseTaskOverlayDate, getTaskDateRange, findLaneAncestor,
            getRawStyleValue, isRealColor, getLaneColorForCard, stripHtmlAndPlaceholders,
            getRawTextLabel, getCellCenter, sideToward, anchorOnSide,
            getLaneStatusKeyForTask, isTilerGroup, dispatchYearFilterChangedForTaskOverlay, getLinkSet
        };
    }
    root.TrellisTaskOverlay = Object.freeze({ create });
})(window);
