<template>
  <div class="app-root" :class="{ 'video-mini-active': videoMode === 'mini', 'reader-scroll-locked': playerStore.isUserScrolling, 'hide-review-marks': !uiStore.showReviewMarks, 'pure-reading': uiStore.pureReadingMode }" :style="{ '--font-scale': uiStore.fontSizeRatio, '--sidebar-width': `${sidebarWidth}px` }">
    <main v-if="isCourseChooserOpen" id="course-chooser" class="course-chooser">
      <button
        v-if="canResumeReading"
        class="glass-back-btn glass-back-chooser"
        type="button"
        data-testid="glass-back-chooser"
        aria-label="返回上次閱讀"
        title="返回上次閱讀"
        @click="resumeReading"
      >
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5 L8 12 L15 19" /></svg>
      </button>
      <section class="course-chooser-inner" aria-labelledby="course-chooser-title">
        <header class="chooser-header">
          <h1 id="course-chooser-title">請選擇課程</h1>
          <p class="chooser-subtitle">逐字稿閱讀平台 · 共 {{ courseStore.visibleCatalog.length }} 門課程</p>
        </header>

        <div v-if="recentCourses.length && !chooserSearch.trim()" class="chooser-recent">
          <span class="chooser-section-label">最近觀看</span>
          <div class="chooser-recent-list">
            <button
              v-for="c in recentCourses"
              :key="'recent-' + c.id"
              class="recent-choice"
              :disabled="isChoosingCourse"
              @click="chooseInitialCourse(c.id)"
            >
              {{ c.title }}
            </button>
          </div>
        </div>

        <div class="chooser-search">
          <input
            id="course-chooser-search"
            v-model="chooserSearch"
            type="search"
            placeholder="搜尋課程名稱、法師或說明…"
            aria-label="搜尋課程"
          />
        </div>

        <div class="chooser-cross-search">
          <button type="button" class="cross-search-open-btn" data-testid="cross-search-open-chooser" @click="isCrossSearchOpen = true">跨講搜尋</button>
        </div>

        <div class="course-choice-grid">
          <button
            v-for="course in displayedCourses"
            :key="course.id"
            class="course-choice"
            :disabled="isChoosingCourse"
            :title="`${course.master}${course.sessionLabel || (course.sessionCount ? ` · ${course.sessionCount} 講` : '')}${course.description ? `\n${course.description}` : ''}`"
            @click="chooseInitialCourse(course.id)"
          >
            <span
              class="course-choice-icon"
              :style="course.accent ? { background: course.accent } : undefined"
              aria-hidden="true"
            >{{ course.icon || '📚' }}</span>
            <span class="course-choice-label">{{ course.title }}</span>
            <span class="course-choice-badge">
              <span class="course-media-badge" aria-hidden="true">{{ course.mediaType === 'video/youtube' ? '🎬' : '🎧' }}</span>
              <span>{{ course.master }}</span>
              <span v-if="course.sessionLabel || course.sessionCount">· {{ course.sessionLabel || `${course.sessionCount} 講` }}</span>
            </span>
            <span v-if="course.description" class="course-choice-desc">{{ course.description }}</span>
          </button>
          <p v-if="!displayedCourses.length" class="chooser-empty">沒有符合「{{ chooserSearch }}」的課程。</p>
        </div>

        <footer class="chooser-footer">
          <div class="chooser-secret" data-testid="secret-entry">
            <template v-if="!secretEntryStore.unlocked">
              <form class="chooser-secret-form" @submit.prevent="submitSecretEntry">
                <label class="chooser-secret-label" for="secret-entry-input">輸入暗語顯示隱藏講次</label>
                <div class="chooser-secret-row">
                  <input
                    id="secret-entry-input"
                    v-model="secretEntryInput"
                    type="password"
                    autocomplete="off"
                    placeholder="暗語"
                    :aria-invalid="secretEntryError ? 'true' : 'false'"
                    aria-describedby="secret-entry-note"
                    data-testid="secret-entry-input"
                  />
                  <button type="submit" class="chooser-secret-btn" data-testid="secret-entry-submit">送出</button>
                </div>
              </form>
              <p v-if="secretEntryError" class="chooser-secret-error" role="alert" data-testid="secret-entry-error">{{ secretEntryError }}</p>
            </template>
            <template v-else>
              <p class="chooser-secret-status" role="status" data-testid="secret-entry-unlocked">已顯示隱藏講次（{{ hiddenCourseCount }} 門）</p>
              <button type="button" class="chooser-secret-btn" data-testid="secret-entry-clear" @click="clearSecretEntry">清除暗語</button>
            </template>
            <p id="secret-entry-note" class="chooser-secret-note">暗語只用來整理入口，不是密碼保護；知道連結的人仍可直接開啟。解鎖後跨講搜尋也包含隱藏講次。</p>
          </div>
          <p>逐字稿由音檔轉寫產出；未經人工校稿者標示為待閱校版。</p>
          <p>版權屬原作者，此處僅自學參考用，禁止轉載。</p>
        </footer>
      </section>
    </main>
    <template v-else>
    <PureReadingToolbar
      v-if="uiStore.pureReadingMode"
      :theme="uiStore.theme"
      :font-size-ratio="uiStore.fontSizeRatio"
      @set-theme="setTheme"
      @zoom-font="zoomFont"
      @exit="togglePureReadingMode"
    />
    <!-- 閱讀頁右上角玻璃返回鈕（手機限定；桌機由 header 右群導航） -->
    <button
      class="glass-back-btn glass-back-reader"
      type="button"
      data-testid="glass-back-reader"
      aria-label="返回課程選擇"
      title="返回課程選擇"
      @click="openCourseChooserFromReader"
    >
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5 L8 12 L15 19" /></svg>
    </button>
    <!-- 頂部 3 段式導航欄 (Sticky Header) -->
    <header class="app-header mobile-reader-header">
      <div class="header-left">
        <button
          id="sidebar-toggle"
          class="icon-btn"
          aria-label="切換目錄"
          :aria-expanded="isDesktopViewport ? !isSidebarCollapsed : uiStore.isMobileDrawerOpen"
          title="切換側邊欄 (捷徑: [ )"
          @click="toggleSidebar"
        >
          ☰
        </button>
        <div class="brand">
          <h1 class="brand-title">{{ currentCourseTitle }}</h1>
          <span class="course-badge">{{ currentCourseMaster }}</span>
        </div>

      </div>

      <div class="header-center">
        <div role="group" aria-label="資料：跨講搜尋" class="cross-search-group"><span class="header-group-label">資料</span>
        <button
          id="cross-search-btn"
          class="cross-search-open-btn"
          data-testid="cross-search-open"
          title="跨課程、跨講次搜尋逐字稿段落"
          @click="isCrossSearchOpen = true"
        >
          跨講搜尋
        </button>
        </div>
        <div class="search-box" data-testid="reader-search-box">
          <span class="search-scope">本講</span>
          <span class="search-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><circle cx="10.5" cy="10.5" r="6.5" /><path d="m16 16 5 5" /></svg></span>
          <input
            id="search-input"
            ref="searchInputRef"
            v-model="searchQuery"
            type="text"
            placeholder="搜尋講記... (⌘K)"
            aria-label="搜尋本講逐字稿"
            @keydown.enter.prevent="handleSearchKeydown"
          />
          <span v-if="searchQuery && !searchMatches.length" class="results-count" aria-live="polite">0 個結果</span>
          <div v-if="searchMatches.length > 0" class="search-nav-tools">
            <span id="search-results-counter" class="results-count" aria-live="polite">
              {{ currentMatchIndex + 1 }} / {{ searchMatches.length }} · {{ Math.round((currentMatchIndex + 1) / searchMatches.length * 100) }}%
            </span>
            <button id="search-prev-btn" aria-label="上一個搜尋結果" class="search-arrow-btn" @click="handlePrevMatch">▲</button>
            <button id="search-next-btn" aria-label="下一個搜尋結果" class="search-arrow-btn" @click="handleNextMatch">▼</button>
          </div>
        </div>
      </div>

      <details class="header-tools" :open="headerToolsOpen" @toggle="onHeaderToolsToggle"><summary>功能（閱讀／校勘／資料）</summary>
      <div class="header-right">
        <div class="header-group" role="group" aria-label="閱讀"><span class="header-group-label">閱讀</span>
        <button
          id="course-overview-btn"
          class="header-btn overview-trigger-btn"
          title="開啟 219 講全景大網格總覽"
          @click="isOverviewModalOpen = true"
        >
          總覽
        </button>
        <button
          id="download-transcript-btn"
          class="header-btn"
          :title="downloadTranscriptTitle"
          :disabled="isLoading || paragraphs.length === 0"
          @click="handleDownloadTranscript"
        >
          逐字稿
        </button>
        <button
          id="pure-reading-toggle"
          class="header-btn"
          data-testid="pure-reading-toggle"
          aria-label="切換純閱讀模式"
          :aria-pressed="uiStore.pureReadingMode"
          title="純閱讀模式（隱藏播放器列、目錄與科判面板）"
          @click="togglePureReadingMode"
        >
          純閱讀
        </button>
        <div class="theme-selector">
          <button
            id="theme-parchment-btn" aria-label="紙墨雅緻" :aria-pressed="uiStore.theme === 'parchment'"
            class="theme-btn"
            :class="{ active: uiStore.theme === 'parchment' }"
            title="紙墨雅緻 (預設)"
            @click="setTheme('parchment')"
          >
            紙
          </button>
          <button
            id="theme-zen-btn" aria-label="靜慮夜讀" :aria-pressed="uiStore.theme === 'zen-dark'"
            class="theme-btn"
            :class="{ active: uiStore.theme === 'zen-dark' }"
            title="靜慮夜讀"
            @click="setTheme('zen-dark')"
          >
            夜
          </button>
          <button
            id="theme-sepia-btn" aria-label="貝葉古卷" :aria-pressed="uiStore.theme === 'sepia'"
            class="theme-btn"
            :class="{ active: uiStore.theme === 'sepia' }"
            title="貝葉古卷"
            @click="setTheme('sepia')"
          >
            秋
          </button>
        </div>

        <div class="font-controls">
          <button class="small-btn" aria-label="縮小字級" @click="zoomFont(-0.1)">A-</button>
          <span class="font-ratio">{{ uiStore.fontSizeRatio.toFixed(1) }} 倍</span>
          <button class="small-btn" aria-label="放大字級" @click="zoomFont(0.1)">A+</button>
        </div>

        </div>
        <div class="header-group" role="group" aria-label="校勘"><span class="header-group-label">校勘</span>
          <button class="header-btn" :aria-pressed="proofreadMode" aria-label="切換校核模式" @click="proofreadMode=!proofreadMode">校核</button>
        <button
          id="export-notes-btn"
          class="header-btn"
          title="匯出當講校勘修訂與研讀心得為 Markdown 檔案"
          @click="handleExportNotes"
        >
          筆記（下載 Markdown）
        </button>
        </div>
        <div class="header-group" role="group" aria-label="資料"><span class="header-group-label">資料</span>
        <button
          id="sync-modal-btn"
          class="header-btn"
          title="本機校勘同步 (Port 9091)"
          @click="isSyncModalOpen = true"
        >
          同步
        </button>
        <button
          id="review-modal-btn"
          class="header-btn"
          title="講次品質評分（僅存本機，尚未送出）"
          @click="isReviewModalOpen = true"
        >
          評分
        </button>
        <a
          href="review.html"
          target="_blank"
          class="header-btn review-center-link"
          title="開啟 AI 審核控制台"
        >
          審核
        </a>
        </div>
      </div></details>
    </header>

    <ViewsSheet />
    <!-- 手機閱讀設定列（字級／主題）；原假頁籤已刪除（UX Stage 1） -->
    <MobileReaderControls
      :theme="uiStore.theme"
      :font-size-ratio="uiStore.fontSizeRatio"
      :auto-follow="uiStore.autoFollow"
      @set-theme="setTheme"
      @zoom-font="zoomFont"
      @toggle-auto-follow="toggleAutoFollow"
      @toggle-pure-reading="togglePureReadingMode"
    />

    <!-- 主體佈局容器 -->
    <div class="app-layout">
      <!-- 左欄側邊欄 (講次列表) -->
      <aside
        class="sidebar"
        :class="{
          collapsed: isSidebarCollapsed,
          'mobile-open': uiStore.isMobileDrawerOpen,
        }"
      >
        <div class="sidebar-header">
          <select
            id="course-select"
            v-model="courseStore.currentCourseId"
            class="course-dropdown"
          >
            <option v-if="isUnlistedCourse(courseStore.currentCourseId) && !secretEntryStore.unlocked" :value="courseStore.currentCourseId" disabled hidden>
              {{ courseStore.currentCourse.title }} ({{ courseStore.currentCourse.master }})
            </option>
            <option
              v-for="c in courseStore.visibleCatalog"
              :key="c.id"
              :value="c.id"
            >
              {{ c.title }} ({{ c.master }})
            </option>
          </select>
          <input
            id="sidebar-filter"
            v-model="sidebarFilter"
            type="text"
            placeholder="快速篩選 (如 02A, p.63)..."
            class="filter-input"
          />
        </div>

        <ul class="session-list">
          <li
            v-for="(s, idx) in filteredSessions"
            :key="s.id"
            class="session-item"
            :class="{ active: s.id === currentSessionId }"
            :aria-current="s.id === currentSessionId ? 'page' : undefined"
            :tabindex="sessionTabIndex(idx)"
            role="button"
            @focus="rovingSessionId = s.id"
            @keydown.enter.prevent="selectSession(s.id)"
            @keydown.space.prevent="selectSession(s.id)"
            @keydown.down.prevent="moveSessionFocus(1)"
            @keydown.up.prevent="moveSessionFocus(-1)"
            @keydown.home.prevent="moveSessionFocus(-9999)"
            @keydown.end.prevent="moveSessionFocus(9999)"
            @click="selectSession(s.id)"
          >
            <div class="session-main">
              <span class="session-id">{{ s.displaySessionId || s.id }}</span>
              <span class="session-title">{{ s.title }}</span>
              <TrustStatusLabel :tier="resolveTrustTier(s)" compact />
            </div>
            <div v-if="s.page" class="session-meta">
              <span class="page-tag">{{ s.page }}</span>
            </div>
          </li>
        </ul>

        <a class="header-btn" :href="correctionDatesUrl">📅 各講最後校訂日期（課程末頁）</a>

        <!-- 側邊欄拖曳調整把手 -->
        <div
          id="sidebar-resizer"
          class="sidebar-resizer"
          @mousedown="startResizing"
        ></div>
      </aside>

      <!-- 遮罩 (手機端抽屜背景) -->
      <div
        v-if="uiStore.isMobileDrawerOpen"
        class="sidebar-backdrop"
        @click="uiStore.closeAllDrawers"
      ></div>

      <!-- 右欄閱讀主區 (780px 黃金行寬) -->
      <main id="transcript-container" class="main-reader">
        <!-- 麵包屑導航 -->
        <nav class="reader-breadcrumb">
          <span class="crumb-home" @click="isOverviewModalOpen = true">{{ currentCourseTitle }}</span>
          <span class="crumb-sep">/</span>
          <span class="crumb-current">{{ currentSessionInfo?.displaySessionId || currentSessionId }} {{ currentSessionInfo?.title || '' }}</span>
        </nav>

        <SessionLoadError
          v-if="sessionLoadError"
          :message="sessionLoadError"
          @retry="retryLoadSession"
        />
        <p v-else-if="isLoading" class="session-loading" role="status" data-testid="session-loading">載入中…</p>

        <!-- 課程尚無逐字稿時的空狀態（取代舊版載入不存在的講次） -->
        <section v-if="hasEmptyTranscript" class="transcript-empty-state">
          <h1 class="transcript-empty-title">本課程尚無逐字稿</h1>
          <p class="transcript-empty-message">
            {{ currentCourseTitle }} 目前沒有可閱讀的講次。逐字稿完成後將自動上架，敬請期待。
          </p>
        </section>

        <!-- 動態即時科判祖先鏈 (Sticky Doctrinal Bar) -->
        <div
          v-if="!hasEmptyTranscript && visibleTOCChain.length > 0"
          class="sticky-doctrinal-bar"
          :class="{ 'is-preview': tocChainIsPreview }"
          :data-toc-preview="tocChainIsPreview ? 'true' : undefined"
          :title="tocChainIsPreview ? '尚未到第一個科判錨點，先預覽本講起始科判' : undefined"
        >
          <span v-if="tocChainIsPreview" class="toc-preview-badge" role="note" aria-label="預覽：尚未到達第一個科判錨點">預覽</span>
          <span class="breadcrumb-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M6 3h9l3 3v15H6z" /><path d="M15 3v4h4M9 12h6M9 16h6" /></svg></span>
          <span
            v-for="(node, idx) in visibleTOCChain"
            :key="node.id"
            class="chain-crumb"
          >
            {{ node.title }}
            <span v-if="idx < visibleTOCChain.length - 1" class="crumb-sep">></span>
          </span>
        </div>

        <!-- 書籤／科判目錄／導讀／原始提綱／討論問題：預設收合，讓正文進首屏（試驗場 F1） -->
        <details
          ref="prepDetailsRef"
          class="reader-prep"
          data-testid="reader-prep"
          @toggle="prepOpen = $event.target.open"
        >
          <summary class="reader-prep-summary">個人書籤、科判目錄、導讀與原始課程提綱</summary>
          <div class="reader-prep-body">
        <!-- 內容全部留在 DOM（<details> 收合時原生隱藏），書籤深連結、release 文字比對與導讀證據都不受收合影響 -->
        <BookmarkPanel :loading="isLoading" :course-id="courseStore.currentCourseId" :session-id="currentSessionId" :sentences="paragraphs.flatMap(p => p.sentences || [])" @seek="seekToTime" />
        <!-- 雙視角科判手風琴 (對齊 V1) -->
        <TOCAccordion
          v-if="!hasEmptyTranscript && currentTocTree.length > 0"
          ref="tocAccordionRef"
          id="toc-accordion-root"
          :toc-nodes="currentTocTree"
          :book-toc-nodes="courseStore.tocTree || []"
          :active-session-id="currentSessionId"
          :current-time="playerStore.currentTime"
          @seek="handleTOCSeek"
          @opened="openPrepDetails"
        />
        <TranscriptOverview
          v-if="currentTranscriptOverview"
          :overview="currentTranscriptOverview"
          @seek="seekToSentence"
        />

        <section v-if="sourceOutline" class="source-outline" aria-label="原始課程提綱">
          <h2 class="source-outline-heading">原始課程提綱</h2>
          <ol class="source-outline-list">
            <li v-for="item in sourceOutline.courseOutline" :key="item">{{ item }}</li>
          </ol>
          <details v-if="currentDiscussionQuestions.length > 0" class="source-outline-details">
            <summary class="source-outline-summary">
              原典研討問題索引（共 {{ sourceOutline.discussionOutline.length }} 題；本講已依下方 {{ currentDiscussionQuestions.length }} 個核心討論單元對位）
            </summary>
            <h3 class="source-outline-questions-heading">研討問題索引</h3>
            <ol class="source-outline-questions">
              <li v-for="(item, index) in sourceOutline.discussionOutline" :key="`${index}-${item}`">{{ item }}</li>
            </ol>
            <span class="source-outline-note">共 {{ sourceOutline.discussionOutline.length }} 題</span>
          </details>
          <template v-else>
            <h3 class="source-outline-questions-heading">研討問題索引</h3>
            <ol class="source-outline-questions">
              <li v-for="(item, index) in sourceOutline.discussionOutline" :key="`${index}-${item}`">{{ item }}</li>
            </ol>
            <span class="source-outline-note">共 {{ sourceOutline.discussionOutline.length }} 題；逐字稿時間與問題對應仍需校準</span>
          </template>
        </section>

        <section
          v-if="currentDiscussionQuestions.length"
          class="discussion-question-index"
          aria-label="本講討論問題"
        >
          <h2>本講討論問題</h2>
          <ol>
            <li v-for="question in currentDiscussionQuestions" :key="question.id">
              <button type="button" @click="seekToSentence(question.sentenceId)">
                {{ question.displayQuestion }}
              </button>
            </li>
          </ol>
        </section>
          </div>
        </details>

        <!-- 逐字稿本文 (文章自然排版) -->
        <AdjudicationPanel v-if="adjudication.enabled" :candidates="adjudication.candidates.value" :initial-session="currentSessionId" :error="adjudication.error.value" :audition-status="adjudication.auditionStatus.value" @audition="adjudication.playCandidate" @stop-audition="adjudication.stopAudition" />
        <article v-if="!hasEmptyTranscript" class="transcript-article">
          <!-- 文章開頭：講次標題與校勘時間標記 -->
          <header class="session-article-header">
            <h1 class="session-article-title">
              {{ currentSessionInfo?.title || (currentSessionId ? `第 ${currentSessionId} 講` : '載入中…') }}
            </h1>
            <ReaderNotice v-if="currentReaderNotice" :key="currentSessionId" :notice="currentReaderNotice" :review-url="currentQualityReviewUrl" />
            <div class="session-article-meta">
              <span
                v-if="currentReaderRebuiltAt || currentLastUpdated"
                class="meta-tag update-tag"
                :class="{ 'rebuild-tag': Boolean(currentReaderRebuiltAt) }"
                :title="currentReaderRebuiltAt ? '目前顯示之重整版核定更新日期；未逐句聽核' : '此講次逐字稿最後校正修訂日期'"
              >
                🕒 {{ currentReaderRebuiltAt ? '重整版最後更新' : '最後校正更新' }}：{{ currentReaderRebuiltAt || currentLastUpdated }}
              </span>
              <span v-if="currentReaderRebuiltAt && currentLastUpdated" class="meta-tag source-update-tag">底稿校正日期：{{ currentLastUpdated }}</span>
              <TrustStatusLabel :tier="currentTrustTier" :label="currentTranscriptLabel" />
              <button v-if="currentTrustTier === '待閱校版' && adjudication.sessionCandidates.value.some(c => c.confidence === 'unambiguous')" type="button" class="transition-note-toggle" :aria-pressed="!adjudication.hidden.value" @click="adjudication.toggleHidden">{{ adjudication.hidden.value ? '顯示過渡旁註' : '隱藏過渡旁註' }}</button>
              <span v-if="currentSessionInfo?.page" class="meta-tag page-tag">
                📖 底本頁碼：{{ currentSessionInfo.page }}
              </span>
            </div>
            <p v-if="currentRebuildUrl"><a :href="currentRebuildUrl">{{ currentSessionInfo?.sourceRebuildStatus === 'reading-approved' ? (currentReaderRebuiltAt ? '重整版原稿對照（本文已套用）' : '正式重整版（已閱讀確認，未逐句聽核）') : '原稿重整版：連續閱讀、校字與原稿對照（待聽核）' }} →</a></p>
            <div class="session-header-actions">
              <button
                id="download-transcript-mobile-btn"
                class="session-download-btn"
                :title="downloadTranscriptTitle"
                :disabled="isLoading || paragraphs.length === 0"
                @click="handleDownloadTranscript"
              >
                下載逐字稿
              </button>
              <button
                v-if="hasAnyVerbatim"
                id="toggle-all-verbatim-btn"
                type="button"
                class="verbatim-global-toggle-btn"
                :class="{ active: isAllVerbatimExpanded }"
                data-testid="toggle-all-verbatim-btn"
                @click="toggleAllVerbatim"
              >
                {{ isAllVerbatimExpanded ? '💬 收合全部課堂原話' : '💬 展開全部課堂原話' }}
              </button>
              <button
                id="toggle-study-guide-btn"
                v-if="currentStudyGuideUrl"
                type="button"
                class="session-download-btn"
                data-testid="toggle-study-guide-btn"
                title="開啟/收合本講研讀講記抽屜 (快速鍵: G)"
                @click="toggleStudyGuideDrawer"
              >
                📖 研讀講記
              </button>
              <a
                v-if="currentDialogueTranscriptUrl"
                id="open-dialogue-transcript-btn"
                :href="currentDialogueTranscriptUrl"
                target="_blank"
                rel="noopener noreferrer"
                class="session-download-btn"
                data-testid="open-dialogue-transcript-btn"
                title="開啟五層思辨學習版逐字稿網頁"
              >
                🧭 五層思辨學習版
              </a>
            </div>
            <div
              v-if="currentAgentReviewStatus === 'completed'"
              class="agent-review-summary"
              data-testid="agent-review-summary"
            >
              🤖 Agent 已審核 {{ currentAgentReviewedCount.toLocaleString() }} 句；
              <strong>{{ currentAgentUncertainCount.toLocaleString() }} 句仍需人工判定</strong>
            </div>

            <p v-if="isPrivateAudio" class="audio-access-notice">限內部網路預覽；公開訪客仍可閱讀逐字稿。</p>
            <p v-if="activeMediaType === 'audio/mp3' && !isLoading && (audioSourceMissing || audioLoadFailed)" class="audio-unavailable-banner" role="status" data-testid="audio-unavailable">目前音檔不可用，仍可閱讀逐字稿。</p>

            <!-- YouTube 影片嵌入視窗 (釋量論課程影音同步) -->
            <div
              v-if="activeMediaType === 'video/youtube' && currentYoutubeVideoId"
              class="youtube-player-container"
              :class="{ 'is-floating': videoMode === 'floating', 'is-mini': videoMode === 'mini' }"
              :data-video-mode="videoMode"
            >
              <button
                class="floating-video-toggle"
                data-testid="floating-video-toggle"
                :aria-pressed="videoMode !== 'inline'"
                @click="cycleVideoMode"
              >{{ videoModeToggleLabels[videoMode] }}</button>
              <iframe
                id="youtube-iframe"
                class="youtube-iframe"
                :src="youtubeIframeSrc"
                title="YouTube 影音講記"
                frameborder="0"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                referrerpolicy="strict-origin-when-cross-origin"
                allowfullscreen
              ></iframe>
            </div>
            <p
              v-if="currentTranscriptStatus === 'not-transcribed'"
              class="transcript-pending-notice"
            >此影片已上架，逐字稿尚待製作。</p>
          </header>

          <button type="button" class="proofread-toggle" :aria-pressed="proofreadMode" @click="proofreadMode = !proofreadMode">{{ proofreadMode ? '結束校核模式' : '進入校核模式' }}</button>
          <ProofreadPanel v-if="proofreadMode" :key="`${courseStore.currentCourseId}-${currentSessionId}`" :course="courseStore.currentCourseId" :session="currentSessionId" :sentences="proofreadSentences" :active-id="playerStore.activeSentenceId" :playback-rate="playerStore.playbackRate" :current-time="playerStore.currentTime" :playing="isMediaPlaying" :audio-error="proofreadAudioError" @rate="playerStore.playbackRate=$event" @mode="proofreadPlayback=$event" @pause="pauseMedia" @pending="proofreadHasPending=$event" @play="playProofreadSentence" />

          <SuggestionPanel
            v-if="suggestionPanelOpen"
            ref="suggestionPanelRef"
            :visible="suggestions.visible.value"
            :decisions="suggestions.decisions.value"
            :counts="suggestions.counts.value"
            :groups="suggestions.groups.value"
            :filter="suggestions.filter.value"
            :filtered="suggestions.filtered.value"
            :cursor="suggestions.cursor.value"
            :error="suggestions.error.value"
            :export-json="suggestions.exportJson"
            @close="suggestionPanelOpen = false"
            @update:filter="suggestions.filter.value = $event as any"
            @select="seekToSuggestion"
            @set-cursor="suggestions.cursor.value = $event"
            @move="moveSuggestion"
            @accept="suggestions.decide($event, 'accept')"
            @reject="suggestions.decide($event, 'reject')"
            @undo="suggestions.undo($event)"
            @accept-group="suggestions.decideGroup($event, 'accept')"
            @audition="auditionSuggestion"
            @toggle-play="toggleMediaPlay()"
          />

          <StudyScaffoldingPanel
            v-if="currentStudyScaffolding"
            :scaffolding="currentStudyScaffolding"
            v-model:reading-mode="scaffoldingReadingMode"
            @seek="seekToTime"
          />

          <div
            v-if="!proofreadMode"
            v-for="p in paragraphs"
            :key="p.id"
            v-show="scaffoldingReadingMode === 'full' || !currentStudyScaffolding || p.speaker?.includes('法師') || p.heading || p.teacherSummary"
            :id="p.id"
            :data-qa-kind="qaMarks.mark(p.id)?.kind || 'unknown'"
            class="paragraph-block"
          >
            <QaParagraphLabel v-if="qaMarks.enabled.value" :mark="qaMarks.mark(p.id)" />
            <div v-if="p.questionId && isQuestionStart(p)" class="discussion-question-heading">
              <span>討論問題</span>
              <h3>{{ questionFor(p.questionId)?.displayQuestion }}</h3>
            </div>
            <!-- 科判導讀小標題（避免與上方討論問題標題重複） -->
            <h3
              v-if="p.heading && (!p.questionId || !isQuestionStart(p) || (p.heading !== questionFor(p.questionId)?.displayQuestion && p.heading !== questionFor(p.questionId)?.question))"
              class="transcript-heading"
            >
              {{ p.heading }}
            </h3>

            <!-- Phase 2: 內嵌科判導引小卡 (對齊 V1) -->
            <div
              v-if="p.tocAnchorNode && p.tocAnchorNode.title !== p.heading"
              class="toc-anchor-card"
              :aria-label="'科判節點：' + p.tocAnchorNode.title"
            >
              <span class="toc-anchor-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="m15 3 6 6-3 3-3-3-5 5-2-2 5-5-3-3z" /><path d="m9 15-5 5" /></svg></span>
              <span class="toc-anchor-title">{{ p.tocAnchorNode.title }}</span>
              <span v-if="p.tocAnchorNode.page" class="toc-anchor-page">p.{{ p.tocAnchorNode.page }}</span>
              <span class="toc-anchor-ts">{{ formatTime(p.tocAnchorNode.timestamp) }}</span>
            </div>

            <!-- 段首原音時間標籤 -->
            <button
              v-if="typeof p.start === 'number' && p.start >= 0"
              type="button"
              class="paragraph-ts-badge"
              :title="'跳轉至此段原音 ' + formatTime(p.start)"
              @click.stop="seekParagraph(p)"
            >
              ▶ {{ formatTime(p.start) }}
            </button>
            <span
              v-if="p.speaker"
              class="verbatim-speaker-badge"
              :class="p.speaker.includes('學員') ? 'speaker-student' : 'speaker-geshe'"
            >【{{ p.speaker }}】</span>

            <!-- 內嵌精校口語逐字稿抽屜開關 -->
            <button
              v-if="p.verbatimSentences && p.verbatimSentences.length > 0"
              type="button"
              class="paragraph-verbatim-badge"
              :class="{ open: Boolean(expandedVerbatimParagraphs[p.id]) }"
              :data-testid="`verbatim-toggle-${p.id}`"
              :title="expandedVerbatimParagraphs[p.id] ? '收合本段精校課堂原話' : '展開對照本段精校課堂原話（保留問答與口語脈絡）'"
              @click.stop="toggleVerbatimParagraph(p.id)"
            >
              💬 對照課堂原話 ({{ p.verbatimSentences.length }}句) {{ expandedVerbatimParagraphs[p.id] ? '▴' : '▾' }}
            </button>

            <template v-for="s in p.sentences" :key="s.id">
            <span
              :id="s.id"
              class="sentence"
              :class="{
                active: Boolean(s.id && playerStore.activeSentenceId && s.id === playerStore.activeSentenceId),
                'search-matched': Boolean(s.id && searchMatches.length > 0 && searchMatches.some(m => m.sentenceId === s.id)),
                'search-focused': Boolean(s.id && searchMatches[currentMatchIndex]?.sentenceId && searchMatches[currentMatchIndex]?.sentenceId === s.id),
                'has-correction': Boolean(annotationStore.corrections[s.id]),
                'has-review-needed': Boolean(s.reviewNeeded || s.uncertainty || (s.text && (s.text.includes('【存疑】') || s.text.includes('【待定】')))),
                'has-note': Boolean(annotationStore.notes[s.id])
              }"
              :title="getSentenceTitle(s)"
              @pointerdown="startSentenceSelection"
              @click="handleSentenceClick(s)"
              @touchstart="handleSentenceTouchStart($event, s)"
              @touchend="handleSentenceTouchEnd"
              @touchcancel="handleSentenceTouchEnd"
            >
              <button type="button" class="sentence-time" :data-time-label="formatTime(s.start_time)" :aria-label="`播放 ${s.id} 時間碼 ${formatTime(s.start_time)}`" :disabled="Boolean(s.playbackBlockedReason)" @click.stop="playProofreadSentence(s)"></button>
              <template v-for="(segment, segmentIndex) in sentenceSegments(s)" :key="`${s.id}-segment-${segmentIndex}`">
                <span
                  :class="{ 'verse-quote': segment.isVerse, 'treatise-quote': segment.isTreatiseQuote }"
                  :title="segment.isTreatiseQuote ? '《釋量論》原文引用（依逐字稿引號標示）' : (segment.isVerse ? `根本頌第 ${segment.verseIds.join('、')} 頌（文字對照；音檔尚未獨立核驗）` : undefined)"
                ><TransitionNote :text="segment.text" :candidates="annotationStore.corrections[s.id] ? [] : (adjudication.sentenceMap.value.get(s.id) || [])" :tier="currentTrustTier" :hidden="adjudication.hidden.value" /></span>
              </template>
              <button type="button" class="sentence-citation-btn" :aria-label="`複製 ${s.id} 引用`" title="複製引用" @click.stop="handleCopyCitation(s)"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 8h11v12H8z"/><path d="M5 16H3V4h12v2"/></svg></button>
              <BookmarkButton :key="`${courseStore.currentCourseId}-${currentSessionId}-${s.id}`" :sentence="s" :course-id="courseStore.currentCourseId" :session-id="currentSessionId" :course-title="currentCourseTitle" :session-title="currentSessionInfo?.title" :text-status="currentTrustTier" />
              <!-- 待核定徽章 (對齊 V1) -->
              <span
                v-if="s.reviewNeeded || s.uncertainty || (s.text && (s.text.includes('【存疑】') || s.text.includes('【待定】')))"
                class="sentence-review-badge"
                :title="s.uncertainty || '此句存疑，點擊進入編輯器進行核定確認'"
                @click.stop="openSentenceEditor(s)"
              >
                🔍 待核定
              </span>
              <!-- 研讀筆記徽章 (對齊 V1) -->
              <span
                v-if="annotationStore.notes[s.id]"
                class="sentence-note-badge"
                :title="annotationStore.notes[s.id]"
                @click.stop="openSentenceEditor(s)"
              >
                📌 筆記
              </span>
              <!-- AI 建議徽章（唯讀顯示層；裁決不寫入正文） -->
              <button
                v-if="sentenceSuggestionRows(s.id).length"
                type="button"
                class="sentence-suggestion-badge"
                :class="{ 'is-decided': sentenceSuggestionRows(s.id).every(row => suggestions.decisions.value[row.id]) }"
                :data-testid="`suggestion-badge-${s.id}`"
                :aria-label="`${suggestionBadgeLabel(s.id)}，開啟 AI 建議面板`"
                @click.stop="openSuggestionPanel(s)"
              >{{ suggestionBadgeLabel(s.id) }}</button>
              <span
                v-if="acceptedSuggestionRows(s.id).length"
                class="sentence-suggestion-accepted"
                title="已接受（未回寫）；原字保留"
              >
                <template v-for="row in acceptedSuggestionRows(s.id)" :key="`accepted-${row.id}`">
                  <del>{{ row.wrong }}</del><ins>{{ row.correct }}</ins>
                </template>
              </span>
            </span>
            <ReaderFigure v-for="(figure, figureIndex) in s.figures"
              :key="`${courseStore.currentCourseId}-${currentSessionId}-${s.id}-${figure.id}-${figureIndex}`"
              :figure="figure" />
            </template>

            <!-- 內嵌可展開「精校課堂原話」對照抽屜 -->
            <div
              v-if="p.verbatimSentences && p.verbatimSentences.length > 0 && expandedVerbatimParagraphs[p.id]"
              class="verbatim-drawer"
              :data-testid="`verbatim-drawer-${p.id}`"
            >
              <div class="verbatim-drawer-header">
                <span class="verbatim-drawer-title">💬 課堂原話對照（{{ currentVerbatimLabel || '逐字忠實原話・僅校錯別字與語氣詞' }}・點擊單句聽原音、連擊兩下可校對）</span>
                <button
                  type="button"
                  class="verbatim-drawer-close"
                  @click.stop="toggleVerbatimParagraph(p.id)"
                >
                  收合 ▴
                </button>
              </div>
              <div class="verbatim-sentence-list">
                <div
                  v-for="vs in p.verbatimSentences"
                  :id="vs.id"
                  :key="vs.id"
                  class="verbatim-sentence-item sentence"
                  :class="{
                    active: Boolean(
                      (vs.id && playerStore.activeSentenceId === vs.id) ||
                      (playerStore.currentTime > 0 && playerStore.currentTime >= vs.start_time && playerStore.currentTime < vs.end_time)
                    ),
                    'search-matched': Boolean(vs.id && searchMatches.length > 0 && searchMatches.some(m => m.sentenceId === vs.id)),
                    'search-focused': Boolean(vs.id && searchMatches[currentMatchIndex]?.sentenceId && searchMatches[currentMatchIndex]?.sentenceId === vs.id),
                    'has-correction': Boolean(annotationStore.corrections[vs.id]),
                    'has-note': Boolean(annotationStore.notes[vs.id])
                  }"
                  :title="getSentenceTitle(vs)"
                  @pointerdown="startSentenceSelection"
                  @click.stop="handleSentenceClick(vs)"
                  @touchstart="handleSentenceTouchStart($event, vs)"
                  @touchend="handleSentenceTouchEnd"
                  @touchcancel="handleSentenceTouchEnd"
                >
                  <span class="verbatim-ts">[{{ formatTime(vs.start_time) }}]</span>
                  <span
                    v-if="vs.speaker"
                    class="verbatim-speaker-badge"
                    :class="vs.speaker.includes('學員') ? 'speaker-student' : 'speaker-geshe'"
                  >【{{ vs.speaker }}】</span>
                  <span class="verbatim-text">
                    <template v-for="(segment, segmentIndex) in sentenceSegments(vs)" :key="`${vs.id}-vseg-${segmentIndex}`">
                      <span
                        :class="{ 'verse-quote': segment.isVerse, 'treatise-quote': segment.isTreatiseQuote }"
                      >{{ segment.text }}</span>
                    </template>
                  </span>
                  <span
                    v-if="vs.reviewNeeded || vs.uncertainty || (vs.text && (vs.text.includes('【存疑】') || vs.text.includes('【待定】')))"
                    class="sentence-review-badge verbatim-review-badge"
                    :title="vs.uncertainty || '此句存疑，點擊核對原音與編輯'"
                    @click.stop="openSentenceEditor(vs)"
                  >🔍 待核定</span>
                  <span
                    v-if="annotationStore.notes[vs.id]"
                    class="sentence-note-badge"
                    :title="annotationStore.notes[vs.id]"
                    @click.stop="openSentenceEditor(vs)"
                  >
                    📌 筆記
                  </span>
                </div>
              </div>
            </div>

            <section v-if="p.teacherSummary" class="teacher-summary" :data-linked-to-audio="p.teacherSummary.linkedToAudio">
              <h4 class="teacher-summary-heading">{{ p.teacherSummary.heading || '法師開示摘要' }}</h4>
              <ul class="teacher-summary-list">
                <li v-for="(item, itemIndex) in p.teacherSummary.items" :key="`${p.id}-summary-${itemIndex}`">{{ item }}</li>
              </ul>
            </section>
          </div>

          <!-- 講末自動導引推薦卡片 -->
          <p v-if="!navInfo.hasNext"><a :href="correctionDatesUrl">下一頁：各講最後校訂日期總表 →</a></p>
          <EndOfSessionCard
            v-if="navInfo.hasNext && hasMediaEnded"
            :key="currentSessionId"
            :next-session-id="navInfo.next?.id"
            :next-session-title="navInfo.next?.title"
            @next="goToNextSession"
          />
        </article>
      </main>
    </div>

    <!-- 浮動操作單一入口：一顆主鈕（回到播放處，一次點擊即回當前播放句並恢復跟隨）＋可展開收合選單（提綱位置）。 -->
    <div
      v-if="playerStore.isUserScrolling"
      class="floating-reader-actions"
      data-testid="floating-reader-actions"
      :class="{ collapsed: !floatingActionsExpanded }"
      @keydown.esc="floatingActionsExpanded = false"
    >
      <!-- DOM 順序：入口在前、選單在後（Tab 由展開鈕往後即進入選單）；視覺靠 column-reverse 讓選單在上。 -->
      <div class="floating-actions-entry" data-testid="floating-actions-entry">
        <button
          id="fab-return-playing"
          class="floating-fab floating-fab-return"
          data-testid="floating-return-playing"
          type="button"
          aria-label="回到目前播放處"
          title="回到目前播放處"
          @click="returnToPlaying"
        >回到播放處</button>
        <button
          ref="floatingActionsToggleRef"
          class="floating-fab floating-fab-toggle"
          type="button"
          :data-testid="floatingActionsExpanded ? 'floating-actions-collapse' : 'floating-actions-expand'"
          :aria-expanded="floatingActionsExpanded"
          aria-controls="floating-actions-menu"
          :aria-label="floatingActionsExpanded ? '收合操作選單' : '展開操作選單'"
          :title="floatingActionsExpanded ? '收合操作選單' : '展開操作選單'"
          @click="toggleFloatingActions"
        ><svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path :d="floatingActionsExpanded ? 'M6 9l6 6 6-6' : 'M6 15l6-6 6 6'" /></svg></button>
      </div>
      <div
        :hidden="!floatingActionsExpanded"
        id="floating-actions-menu"
        class="floating-actions-menu"
        data-testid="floating-actions-menu"
        role="group"
        aria-label="浮動操作選單"
      >
        <span id="scroll-lock-indicator" class="scroll-lock-indicator" role="status" aria-live="polite">手動滾動中</span>
        <button
          id="fab-open-toc-position"
          class="floating-fab floating-fab-toc"
          data-testid="floating-open-toc"
          type="button"
          aria-label="展開目錄並跳到目前提綱位置"
          title="展開目錄並跳到目前提綱位置"
          @click="openCurrentTOCPosition"
        >跳到提綱位置</button>
      </div>
    </div>

    <CopyrightNotice />

    <!-- 置底播放列 -->
    <footer class="fixed-player" :style="proofreadMode ? {position:'static',marginBottom:'220px'} : undefined">
      <div class="player-info">
        <span v-if="isLoading" class="skeleton skeleton-session" data-testid="player-skeleton" aria-hidden="true">&nbsp;</span>
        <span v-else class="now-session">{{ currentSessionId }} 講</span>
        <span v-if="isLoading || mediaDurationPending" class="skeleton skeleton-time" data-testid="player-time-skeleton" aria-hidden="true">&nbsp;</span>
        <span v-else class="time-readout">{{ formatTime(playerStore.currentTime) }}</span>
      </div>

      <div class="player-controls">
        <button
          id="prev-session-btn"
          class="nav-session-btn"
          :disabled="!navInfo.hasPrev"
          title="上一講"
          @click="goToPrevSession"
        >
          上一講
        </button>

        <!-- YouTube 影音控制器 (當課程為 video/youtube 時顯示) -->
        <div
          v-if="activeMediaType === 'video/youtube'"
          class="custom-media-controls"
        >
          <button
            id="media-play-toggle-btn"
            class="custom-play-btn"
            :title="isMediaPlaying ? '暫停' : '播放'"
            @click="toggleMediaPlay"
          >
            {{ isMediaPlaying ? '暫停' : '播放' }}
          </button>
          <button
            id="media-rewind-10-btn"
            class="custom-seek-step-btn"
            title="快退 10 秒 (J)"
            type="button"
            @click="seekRelative(-10)"
          >
            ↺10s
          </button>
          <button
            id="media-forward-10-btn"
            class="custom-seek-step-btn"
            title="快進 10 秒 (L)"
            type="button"
            @click="seekRelative(10)"
          >
            ↻10s
          </button>
          <span class="custom-time-readout">
            {{ formatTime(playerStore.currentTime) }} / {{ formatTime(mediaDuration) }}
          </span>
          <input
            id="media-seek-slider"
            type="range"
            class="custom-seek-slider"
            min="0"
            :max="mediaDuration || 100"
            :value="playerStore.currentTime"
            @input="onSeekSliderChange"
          />
        </div>

        <!-- 精簡播放控制（≤430px 兩列配置第一列）：沿用 toggleMediaPlay/seekToTime，桌面隱藏 -->
        <div class="compact-media-controls" data-testid="compact-media-controls">
          <button
            id="compact-play-toggle-btn"
            class="custom-play-btn compact-play-btn"
            type="button"
            :aria-label="isMediaPlaying ? '暫停播放' : '播放'"
            :title="isMediaPlaying ? '暫停' : '播放'"
            @click="toggleMediaPlay"
          >{{ isMediaPlaying ? '❚❚' : '▶' }}</button>
          <input
            id="compact-seek-slider"
            type="range"
            class="custom-seek-slider compact-seek-slider"
            min="0"
            :max="compactSeekMax"
            :value="playerStore.currentTime"
            aria-label="播放進度"
            @input="onCompactSeekInput"
          />
          <span class="compact-time-readout">{{ formatTime(playerStore.currentTime) }} / {{ mediaDuration ? formatTime(mediaDuration) : '--:--' }}</span>
        </div>

        <!-- 原生音訊標籤 (保留以滿足 DOM Contract，audio/mp3 模式下正常使用) -->
        <audio
          id="audio-element"
          class="native-audio"
          v-show="activeMediaType === 'audio/mp3'"
          controls
          preload="metadata"
          :playbackrate="playerStore.playbackRate"
          @timeupdate="onNativeTimeUpdate"
          @ended="hasMediaEnded = true"
          @play="onNativePlay"
          @pause="onNativePause"
          @error="onNativeAudioError"
          @loadedmetadata="onCompactAudioMetadata"
        ></audio>

        <!-- 狀態與當前句（≤430px 第二列中欄）：載入中與當前句共用同一格，不新增列 -->
        <div class="player-status-slot">
          <span v-if="isAudioLoading" class="audio-loading-status" role="status" aria-live="polite">音檔載入中…</span>
          <span class="player-current-sentence" data-testid="player-current-sentence" :title="currentSentenceText">{{ currentSentenceText }}</span>
        </div>

        <button
          id="next-session-btn"
          class="nav-session-btn"
          :disabled="!navInfo.hasNext"
          title="下一講"
          @click="goToNextSession"
        >
          下一講
        </button>

        <!-- 第二列左欄：倍速＋靜音（≤430px 隱藏原生音訊控制後，音量／靜音由此接手）。
             display:contents 讓桌面迴路不變（兩個按鈕仍是 .player-controls 的直接 flex 子項）。 -->
        <div class="compact-aux-controls" data-testid="compact-aux-controls">
          <button
            id="playback-rate-btn"
            class="rate-btn"
            @click="playerStore.cyclePlaybackRate"
          >
            {{ playerStore.playbackRate.toFixed(1) }}x
          </button>
          <button
            id="compact-mute-btn"
            class="compact-mute-btn"
            data-testid="compact-mute-btn"
            type="button"
            :aria-pressed="isMuted ? 'true' : 'false'"
            :aria-label="isMuted ? '取消靜音' : '靜音'"
            :title="isMuted ? '取消靜音' : '靜音'"
            @click="toggleMute"
          >{{ isMuted ? '🔇' : '🔊' }}</button>
        </div>

        <button
          id="toc-drawer-trigger"
          :disabled="currentTocTree.length === 0"
          class="toc-trigger-btn"
          data-testid="mobile-toc-drawer-btn"
          title="查看科判大綱"
          @click="uiStore.openTOCSheet"
        >
          科判
        </button>
      </div>
    </footer>

    <!-- 彈窗群 -->
    <SentenceEditorModal />

    <LocalSyncModal
      v-if="isSyncModalOpen"
      :course-id="courseStore.currentCourseId"
      :session-id="currentSessionId"
      @close="isSyncModalOpen = false"
    />

    <ReviewRatingModal
      v-if="isReviewModalOpen"
      :course-id="courseStore.currentCourseId"
      :session-id="currentSessionId"
      @close="isReviewModalOpen = false"
    />

    <CourseOverviewModal
      v-if="isOverviewModalOpen"
      :sessions="overviewSessions"
      :current-session-id="currentSessionId"
      :course-title="currentCourseTitle"
      :course-master="currentCourseMaster"
      @select="selectSession"
      @close="isOverviewModalOpen = false"
    />

    <TouchContextMenu
      v-if="touchMenu.visible"
      :x="touchMenu.x"
      :y="touchMenu.y"
      :sentence-text="touchMenu.sentence?.text || ''"
      @play="handleTouchPlay"
      @edit="handleTouchEdit"
      @copy="handleTouchCopy"
      @close="touchMenu.visible = false"
    />

    <!-- 研讀講記側邊抽屜 (Study Guide Drawer) -->
    <StudyGuideDrawer
      :is-open="isStudyGuideOpen"
      :study-guide-url="currentStudyGuideUrl"
      :session-title="currentSessionInfo?.title"
      @close="isStudyGuideOpen = false"
    />

    <!-- Mobile Bottom Sheet TOC Drawer (對齊 V1) -->
    <TOCBottomSheet
      :toc-nodes="currentTocTree"
      :active-session-id="currentSessionId"
      :is-open="uiStore.isTOCSheetOpen"
      :current-time="playerStore.currentTime"
      @close="uiStore.closeAllDrawers"
      @seek="handleTOCSeek"
    />

    <!-- 全域學習與同步通知 Toast Banner (學到資料庫即時回饋) -->
    <Transition name="toast-fade">
      <div
        v-if="uiStore.toast.visible"
        class="global-toast-banner"
        :class="`toast-${uiStore.toast.type}`"
        role="alert"
      >
        <span class="toast-icon">
          {{ uiStore.toast.type === 'success' ? '✨' : uiStore.toast.type === 'warning' ? '⚠️' : uiStore.toast.type === 'error' ? '❌' : 'ℹ️' }}
        </span>
        <span class="toast-message">{{ uiStore.toast.message }}</span>
        <button class="toast-close" @click="uiStore.toast.visible = false">✕</button>
      </div>
    </Transition>
    </template>
    <CrossSearchPanel v-if="isCrossSearchOpen" :current-course-id="courseStore.currentCourseId" @close="isCrossSearchOpen = false" />
  </div>
</template>

<script setup lang="ts">
import { projectApprovedRebuild } from './utils/approvedRebuildReader.js';
import { firstTocAnchorTime, isTocChainPreview } from './utils/tocAnchors';
import { applyTimingOverlay } from './utils/audioCalibrationOverlay.js';
import { ref, computed, nextTick, onMounted, onUnmounted, watch } from 'vue';
import AdjudicationPanel from './components/AdjudicationPanel.vue';
import CrossSearchPanel from './components/CrossSearchPanel.vue';
import TransitionNote from './components/TransitionNote.vue';
import { useAdjudication } from './composables/useAdjudication';
import StudyScaffoldingPanel from './components/StudyScaffoldingPanel.vue';
import { usePlayerStore } from './stores/player';
import {isUnlistedCourse,updateCourseRobots} from './utils/courseVisibility.js';
import { useCourseStore, type CourseMeta } from './stores/course';
import { useSecretEntryStore } from './stores/secretEntry';
import { useUIStore } from './stores/ui';
import { useAnnotationStore } from './stores/annotation';
import SentenceEditorModal from './components/modals/SentenceEditorModal.vue';
import LocalSyncModal from './components/LocalSyncModal.vue';
import ReviewRatingModal from './components/ReviewRatingModal.vue';
import CourseOverviewModal from './components/CourseOverviewModal.vue';
import TOCAccordion from './components/TOCAccordion.vue';
import TOCBottomSheet from './components/TOCBottomSheet.vue';
import {sessionTocProjection,projectionChain,type SessionAnchor} from './composables/sessionTocProjection';
import EndOfSessionCard from './components/EndOfSessionCard.vue';
import TouchContextMenu from './components/TouchContextMenu.vue';
import TranscriptOverview from './components/TranscriptOverview.vue';
import StudyGuideDrawer from './components/StudyGuideDrawer.vue';
import SessionLoadError from './components/SessionLoadError.vue';
import TrustStatusLabel from './components/TrustStatusLabel.vue';
import ViewsSheet from './components/ViewsSheet.vue';
import CopyrightNotice from './components/CopyrightNotice.vue';
import ReaderNotice from './components/ReaderNotice.vue';
import MobileReaderControls from './components/MobileReaderControls.vue';
import PureReadingToolbar from './components/PureReadingToolbar.vue';
import { applyPureReadingBodyFlag, captureReadingAnchor, restoreReadingAnchorStably } from './utils/pureReadingMode';
import { resolveTrustTier } from './utils/trustStatus';
import { searchSentences, navigateMatch, type SearchMatch } from './composables/useSearchEngine';
import { getPrevNextSessions, naturalSortSessions } from './composables/useSessionNavigation';
import { formatMarkdownNotes, downloadMarkdownFile } from './composables/useExportNotes';
import {
  buildTranscriptFilename,
  downloadTranscriptFile,
  formatTranscriptText,
} from './composables/useExportTranscript';
import { handleGlobalKeyDown } from './composables/useKeyboardShortcuts';
import { splitVerseText, type VerseAnnotation } from './composables/useVerseHighlight';
import { selectVerseAnnotations } from './utils/verseAnnotations';
import { seekAndPlayAudio } from './js/audioPlayback.js';
import { createMediaSessionController, type MediaSessionController } from './utils/mediaSession';
import {
  loadPlaybackPosition,
  loadReaderPreferences,
  savePlaybackPosition,
  saveReaderPreferences,
} from './utils/readerPersistence';
import { createJsonResourceCache } from './utils/jsonResourceCache';
import {
  buildTranscriptOverview,
  type TranscriptOverview as TranscriptOverviewData,
} from './composables/useTranscriptOverview';
import { buildDeepLink, parseDeepLink, resolveSegmentAtTime } from './utils/deepLink';
import {scrollToTarget} from './utils/scrollToTarget';
import { markProgrammaticScroll, markUserGesture, isProgrammaticScrollWindow } from './utils/programmaticScroll';
import {auditionWindow} from './utils/adjudication';
import {hasPendingProofread} from './utils/proofreadSync';
import ProofreadPanel from './components/ProofreadPanel.vue';
import SuggestionPanel from './components/SuggestionPanel.vue';
import {useSuggestions} from './composables/useSuggestions';
import BookmarkPanel from './components/BookmarkPanel.vue';
import QaParagraphLabel from './components/QaParagraphLabel.vue';
import {useQaMarks} from './composables/useQaMarks';
import BookmarkButton from './components/BookmarkButton.vue';
import ReaderFigure from './components/ReaderFigure.vue';
import { readerFigures } from './utils/readerFigures';
import { formatSafeQuote } from './utils/citation';

const playerStore = usePlayerStore();
const courseStore = useCourseStore();
const secretEntryStore = useSecretEntryStore();
const uiStore = useUIStore();
const annotationStore = useAnnotationStore();
const readerAbort = new AbortController();
const resourceCache = createJsonResourceCache((url) => fetch(url, { cache: 'no-store', signal: readerAbort.signal }));
const initialReaderPreferences = loadReaderPreferences();
uiStore.$patch({
  theme: initialReaderPreferences.theme,
  fontSizeRatio: initialReaderPreferences.fontSizeRatio,
  autoFollow: initialReaderPreferences.autoFollow,
});
playerStore.playbackRate = initialReaderPreferences.playbackRate;

const mediaSessionController: MediaSessionController = createMediaSessionController({
  callbacks: {
    onPlay: () => { void playMedia(); },
    onPause: () => { pauseMedia(); },
    onSeekBy: (delta) => { seekRelative(delta); },
    onSeekTo: (time) => { seekToTime(time); },
  },
});

const isSidebarCollapsed = ref(false);
const searchQuery = ref('');
const sidebarFilter = ref('');
const currentSessionId = ref('01');
const sidebarWidth = ref(280);
const searchInputRef = ref<HTMLInputElement | null>(null);
const tocAccordionRef = ref<{ revealCurrentPosition?: () => Promise<void> } | null>(null);
const sourceOutline = ref<any>(null);
const currentDiscussionQuestions = ref<any[]>([]);
const currentTranscriptOverview = ref<TranscriptOverviewData | null>(null);
const isAudioLoading = ref(false);
// 音檔「確定失敗」才顯示不可用橫幅；載入中只显示載入中（P1-5）。
const audioLoadFailed = ref(false);
const floatingActionsExpanded = ref(false);
const floatingActionsToggleRef = ref<HTMLButtonElement | null>(null);
const FLOATING_ACTIONS_KEY = 'transcriptions-reader:v1:floating-actions-collapsed';
const isCourseChooserOpen = ref(false);
const suggestionFetchEnabled = ref(false);
const isCrossSearchOpen = ref(false);
const isChoosingCourse = ref(false);
// Keep crawler hints in step with SPA navigation, including the chooser.
watch([() => courseStore.currentCourseId, isCourseChooserOpen], ([courseId, chooser]) => {
  updateCourseRobots(chooser ? '' : courseId);
});

// ── 課程選擇頁：搜尋與最近觀看 ────────────────────────────────
const RECENT_COURSES_KEY = 'szyd-recent-courses';
const chooserSearch = ref('');
const recentCourseIds = ref<string[]>([]);
const secretEntryInput = ref('');
const secretEntryError = ref('');
const hiddenCourseCount = computed(
  () => courseStore.catalog.filter((c: CourseMeta) => isUnlistedCourse(c.id)).length,
);

function submitSecretEntry() {
  if (secretEntryStore.unlock(secretEntryInput.value)) {
    secretEntryInput.value = '';
    secretEntryError.value = '';
  } else {
    secretEntryError.value = '暗語不符，請再試一次';
  }
}

function clearSecretEntry() {
  secretEntryStore.lock();
  secretEntryInput.value = '';
  secretEntryError.value = '';
  // 登出時一併清掉記錄：隱藏講次不該佔用最近觀看名額，
  // 也不讓「返回上次閱讀」停在一門已收起的課程。
  const visibleIds = new Set(courseStore.visibleCatalog.map((c: CourseMeta) => c.id));
  recentCourseIds.value = recentCourseIds.value.filter((id) => visibleIds.has(id));
  try {
    if (recentCourseIds.value.length) localStorage.setItem(RECENT_COURSES_KEY, JSON.stringify(recentCourseIds.value));
    else localStorage.removeItem(RECENT_COURSES_KEY);
  } catch {
    // localStorage 不可用：僅記憶體狀態已更新
  }
  const point = lastReadingPoint.value;
  if (point && !visibleIds.has(point.courseId)) lastReadingPoint.value = null;
}

function loadRecentCourses() {
  try {
    const raw = localStorage.getItem(RECENT_COURSES_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(parsed)) return;
    // 僅保留目前可見目錄中的課程（未解鎖時不含隱藏講次），最多 3 筆
    recentCourseIds.value = parsed
      .filter((id: unknown) => typeof id === 'string' && courseStore.visibleCatalog.some((c: CourseMeta) => c.id === id))
      .slice(0, 3);
  } catch {
    recentCourseIds.value = [];
  }
}

function recordRecentCourse(courseId: string) {
  if (isUnlistedCourse(courseId) && !secretEntryStore.unlocked) return;
  try {
    const next = [courseId, ...recentCourseIds.value.filter((id) => id !== courseId)].slice(0, 3);
    recentCourseIds.value = next;
    localStorage.setItem(RECENT_COURSES_KEY, JSON.stringify(next));
  } catch {
    // localStorage 不可用（隱私模式等）：忽略，不影響選課流程
  }
}

const recentCourses = computed<CourseMeta[]>(() =>
  recentCourseIds.value
    .map((id) => courseStore.visibleCatalog.find((c: CourseMeta) => c.id === id))
    .filter((c): c is CourseMeta => Boolean(c)),
);

const displayedCourses = computed<CourseMeta[]>(() => {
  const q = chooserSearch.value.trim().toLowerCase();
  if (!q) return courseStore.visibleCatalog as CourseMeta[];
  return (courseStore.visibleCatalog as CourseMeta[]).filter((c) =>
    [c.title, c.master, c.description].some((t) => (t || '').toLowerCase().includes(q)),
  );
});
// ─────────────────────────────────────────────────────────────

function chooseInitialCourse(courseId: string) {
  if (isChoosingCourse.value) return;
  isChoosingCourse.value = true;
  recordRecentCourse(courseId);
  courseStore.currentCourseId = courseId;
  const url = new URL(window.location.href);
  url.searchParams.set('course', courseId);
  window.history.replaceState({}, '', url);
  isCourseChooserOpen.value = false;
  void (async () => {
    try {
      await loadRealCourseData();
      const firstSession = courseStore.sessions[0]?.id || '01';
      await loadSession(firstSession);
      isInitialMounted = true;
    } finally {
      isChoosingCourse.value = false;
    }
  })();
}

// 玻璃返回鈕：記錄上次閱讀點，供課程選擇頁「返回上次閱讀」使用。
// App 內網址一律 replaceState（無 pushState），故不用 history.back()，
// 改以狀態還原：同課直接 loadSession；異課設 pendingRestoreSessionId 後由 watcher 還原。
const lastReadingPoint = ref<{ courseId: string; sessionId: string } | null>(null);
const pendingRestoreSessionId = ref<string | null>(null);
const canResumeReading = computed(() => Boolean(lastReadingPoint.value) || recentCourses.value.length > 0);

function resumeReading() {
  const point = lastReadingPoint.value;
  if (point) {
    if (point.courseId === courseStore.currentCourseId) {
      void loadSession(point.sessionId);
    } else {
      pendingRestoreSessionId.value = point.sessionId;
      courseStore.currentCourseId = point.courseId; // watcher 載入後優先使用 pendingRestoreSessionId
    }
  } else if (recentCourses.value.length) {
    chooseInitialCourse(recentCourses.value[0].id);
  }
  isCourseChooserOpen.value = false;
}

function openCourseChooserFromReader() {
  loadRecentCourses();
  isCourseChooserOpen.value = true;
}

// 彈窗狀態
// YouTube 三態：inline（內嵌於文章）→ floating（浮動置頂）→ mini（靠邊縮小）。
// 預設內嵌；單一 #youtube-iframe 元素只切換 class，切換時不重建 iframe。
type VideoMode = 'inline' | 'floating' | 'mini';
const videoMode = ref<VideoMode>('inline');
const VIDEO_MODE_CYCLE: VideoMode[] = ['inline', 'floating', 'mini'];
const videoModeToggleLabels: Record<VideoMode, string> = {
  inline: '📌 浮動置頂',
  floating: '🔻 靠邊縮小',
  mini: '⤢ 還原影片',
};
function cycleVideoMode() {
  const idx = VIDEO_MODE_CYCLE.indexOf(videoMode.value);
  videoMode.value = VIDEO_MODE_CYCLE[(idx + 1) % VIDEO_MODE_CYCLE.length];
}
const hasMediaEnded = ref(false);
const isSyncModalOpen = ref(false);
const isReviewModalOpen = ref(false);
const isOverviewModalOpen = ref(false);

// 觸控懸浮選單
const touchMenu = ref({
  visible: false,
  x: 0,
  y: 0,
  sentence: null as any,
});
let touchTimer: any = null;

// 搜尋結果與導航
const searchMatches = ref<SearchMatch[]>([]);
const currentMatchIndex = ref(0);

const currentCourseTitle = computed(() => {
  const c = courseStore.catalog.find((item) => item.id === courseStore.currentCourseId);
  return c ? c.title : '大乘經典研讀';
});

const correctionDatesUrl = computed(() => `${import.meta.env.BASE_URL || '/'}${courseStore.currentCoursePath}/correction-dates.html`);

const currentCourseMaster = computed(() => {
  const c = courseStore.catalog.find((item) => item.id === courseStore.currentCourseId);
  return c ? c.master : '';
});

const filteredSessions = computed(() => {
  return naturalSortSessions(courseStore.filterSessions(sidebarFilter.value).map(s => ({
    ...s,
    session_id: s.id,
  })));
});

// 導讀／原始提綱／討論問題＋書籤＋科判目錄的收合狀態（預設收合，正文優先）
const prepDetailsRef = ref<HTMLDetailsElement | null>(null);
const prepOpen = ref(false);
// 關閉的 <details> 若僅靠原生 content-visibility: hidden，Chromium 首次捲動仍可能觸發長工作；改由 CSS .reader-prep:not([open]) > .reader-prep-body { display: none } 跳過排版同時保留 DOM 與 textContent。
// 不綁 :open，避免 toggle 事件非同步回寫把剛展開的區塊又關掉。
function openPrepDetails() {
  prepOpen.value = true;
  if (prepDetailsRef.value) prepDetailsRef.value.open = true;
}

// 側欄講次清單採 roving tabindex：219 筆只有 1 筆進 Tab 序列，其餘用 ↑↓/Home/End 移動
// （試驗場 F4：原本 219 個 li[tabindex="0"] 讓鍵盤要按 219 次才到正文）
const rovingSessionId = ref<string | null>(null);

watch(currentSessionId, async (id) => {
  if (id) rovingSessionId.value = id;
  // 換講時重設摺疊狀態，避免 <details> 重新掛載後與 prepOpen 失步。
  prepOpen.value = false;
  if (prepDetailsRef.value) prepDetailsRef.value.open = false;
  // 書籤深連結（?bookmarkId=）要 BookmarkPanel 掛載才會定位，冷啟動先展開。
  if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('bookmarkId')) {
    await nextTick();
    openPrepDetails();
  }
});

const rovingSessionIndex = computed(() => {
  const list = filteredSessions.value;
  if (!list.length) return -1;
  const remembered = list.findIndex(s => s.id === rovingSessionId.value);
  if (remembered >= 0) return remembered;
  const active = list.findIndex(s => s.id === currentSessionId.value);
  return active >= 0 ? active : 0;
});

function sessionTabIndex(idx: number) {
  return idx === rovingSessionIndex.value ? 0 : -1;
}

async function moveSessionFocus(delta: number) {
  const list = filteredSessions.value;
  if (!list.length) return;
  let target: number;
  if (delta <= -9999) target = 0;
  else if (delta >= 9999) target = list.length - 1;
  else target = rovingSessionIndex.value + delta;
  target = Math.min(list.length - 1, Math.max(0, target));
  rovingSessionId.value = list[target].id;
  await nextTick();
  (document.querySelectorAll<HTMLElement>('.session-list > .session-item')[target])?.focus();
}

const sortedAllSessions = computed(() => {
  return naturalSortSessions(courseStore.sessions.map(s => ({
    ...s,
    session_id: s.id,
  })));
});

const navInfo = computed(() => {
  return getPrevNextSessions(sortedAllSessions.value, currentSessionId.value);
});

const currentPublicationState = ref('');
const currentCourseStudyGuides = ref<string[] | null>(null);
const currentAgentReviewStatus = ref('');
const currentAgentReviewedCount = ref(0);
const currentAgentUncertainCount = ref(0);
const currentSessionInfo = computed(() => {
  return courseStore.sessions.find(s => s.id === currentSessionId.value);
});
const currentRebuildUrl = computed(() => {
  const page = currentSessionInfo.value?.sourceRebuildPage;
  return page === `lecture_${currentSessionId.value}_verbatim_rebuild.html`
    ? `${import.meta.env.BASE_URL || '/'}${courseStore.currentCoursePath}/publications/${page}` : '';
});

const isStudyGuideOpen = ref(false);
function resolveStudyGuideCode(courseId: string, sid: string, displayId?: string): string {
  if (courseId !== 'shi-liang-lun-study-group-2025') return sid;
  const raw = (displayId || sid).trim();
  if (raw.endsWith('上')) return `${raw.slice(0, -1).padStart(2, '0')}A`;
  if (raw.endsWith('下')) return `${raw.slice(0, -1).padStart(2, '0')}B`;
  if (/^\d+$/.test(raw)) return raw.padStart(3, '0');
  return raw;
}
const currentStudyGuideUrl = computed(() => {
  const sid = currentSessionId.value;
  if (!sid) return '';
  const cPath = courseStore.currentCoursePath;
  if (!cPath) return '';
  const base = import.meta.env.BASE_URL || '/';
  const explicitPage = currentSessionInfo.value?.studyGuidePage;
  let page: string;
  if (explicitPage) {
    page = explicitPage;
  } else {
    const code = resolveStudyGuideCode(
      courseStore.currentCourseId,
      sid,
      currentSessionInfo.value?.displaySessionId,
    );
    page = `publications/lecture_${code}_study_guide.html`;
  }
  // Manifest gate: only offer a study guide when the asset actually exists.
  const manifest = currentCourseStudyGuides.value;
  if (Array.isArray(manifest) && !manifest.includes(page)) return '';
  return `${base}${cPath}/${page}`;
});

function toggleStudyGuideDrawer() {
  if (!currentStudyGuideUrl.value) return;
  isStudyGuideOpen.value = !isStudyGuideOpen.value;
}

const currentStudyScaffolding = ref<any>(null);
const scaffoldingReadingMode = ref<'full' | 'essence'>('full');
const currentDialogueTranscriptUrl = computed(() => {
  const rel = currentSessionInfo.value?.dialogueTranscriptUrl;
  const cPath = courseStore.currentCoursePath;
  if (!rel || !cPath) return '';
  const base = import.meta.env.BASE_URL || '/';
  return `${base}${cPath}/${rel}`;
});

const activeMediaType = computed(() =>
  currentSessionInfo.value?.mediaType || courseStore.currentMediaType
);

const isPrivateAudio = computed(() => {
  if (activeMediaType.value !== 'audio/mp3' || !currentAudioUrl.value) return false;
  try {
    return new URL(currentAudioUrl.value).hostname.endsWith('.ts.net');
  } catch {
    return false;
  }
});
const audioUnavailableMessage = computed(() => isPrivateAudio.value
  ? '此音訊限內部網路預覽；目前無法播放，您仍可閱讀逐字稿。'
  : '音檔暫時無法播放，請稍後重試；您仍可閱讀逐字稿。'
);

const currentTranscriptStatus = computed(() =>
  currentSessionInfo.value?.transcriptStatus || currentSessionInfo.value?.status || currentSessionInfo.value?.publicationState || currentPublicationState.value || 'unmarked'
);

// UX Stage 1: one reader-facing status vocabulary via resolveTrustTier;
// missing/unknown status fails closed to 初稿. not-transcribed keeps its
// factual label because there is no transcript to grade yet.
const currentTrustTier = computed(() =>
  resolveTrustTier(currentSessionInfo.value ?? currentTranscriptStatus.value)
);
const currentTranscriptLabel = computed(() =>
  currentTranscriptStatus.value === 'not-transcribed'
    ? '🎬 逐字稿待製作'
    : `文字狀態：${currentTrustTier.value}`
);

const downloadTranscriptTitle = computed(() => {
  if (currentTranscriptStatus.value === 'not-transcribed') {
    return '此講次尚無逐字稿可下載';
  }
  return '下載目前講次的純文字逐字稿（含時間碼）';
});

const overviewSessions = computed(() => {
  return sortedAllSessions.value.map(s => ({
    session_id: s.id,
    title: s.title,
    page: s.page,
    date: s.date || '',
    lastUpdated: s.lastUpdated || '',
  }));
});

const activeTOCChain = computed(() => {
  if (currentTocProjection.value) return projectionChain(currentTocProjection.value,playerStore.currentTime);
  return courseStore.computeActiveTOCChain(playerStore.currentTime, currentSessionId.value);
});
// 尚未命中任何節點時，以本講第一個真實科判時間錨點預先顯示祖先鏈。
// 這不是把空 TOC 偽造為有效科判：仍由現有 projectionChain / computeActiveTOCChain 解析真實資料。
// 可避免第一次點擊使科判列突然插入、把正文推走，破壞雙擊編輯。
const visibleTOCChain = computed(() => {
  if (activeTOCChain.value.length) return activeTOCChain.value;
  const firstTime = firstTocAnchorTime(currentTocProjection.value || courseStore.tocTree || [], currentSessionId.value);
  if (firstTime === null) return [];
  return currentTocProjection.value
    ? projectionChain(currentTocProjection.value, firstTime)
    : courseStore.computeActiveTOCChain(firstTime, currentSessionId.value);
});
// 尚未命中錨點而預先顯示的祖先鏈，明確標示為預覽（非即時位置）。
const tocChainIsPreview = computed(() => isTocChainPreview(activeTOCChain.value.length, visibleTOCChain.value.length));

const currentAudioUrl = ref('');
const currentReaderNotice = ref('');
const currentTocProjection = ref<SessionAnchor[]|null>(null);
const currentTocTree = computed(()=>currentTocProjection.value || courseStore.tocTree || []);

// 手機兩列播放器第二列的「當前句」：只顯示目前播放句的純文字（去標記、單行省略）。
// 換講時 store.setSentences([]) 會把 activeSentenceIndex 歸零，因此不會殘留上一講的句子。
const currentSentenceText = computed(() => {
  const index = playerStore.activeSentenceIndex;
  const sentence = index >= 0 ? playerStore.sentences[index] : null;
  const raw = (sentence?.text || '').trim();
  if (!raw) return '';
  return raw
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/\*\*|__|~~|`/g, '')
    .replace(/\s+/g, ' ')
    .trim();
});
const currentVerbatimLabel = ref('');
const currentQualityReviewUrl = ref('');
const currentYoutubeVideoId = ref('');
const youtubeAutoplayStart = ref<number | null>(null);
const youtubeRestoreStart = ref<number | null>(null);
const youtubePendingStart = ref<number | null>(null);
const originUrl = computed(() => (typeof window !== 'undefined' ? window.location.origin : ''));
const youtubeIframeSrc = computed(() => {
  const params = new URLSearchParams({ enablejsapi: '1', origin: originUrl.value });
  const start = youtubeAutoplayStart.value ?? youtubeRestoreStart.value;
  if (start !== null) {
    params.set('start', String(start));
    if (youtubeAutoplayStart.value !== null) {
      params.set('autoplay', '1');
      params.set('mute', '0');
    }
  }
  return `https://www.youtube.com/embed/${currentYoutubeVideoId.value}?${params.toString()}`;
});
const currentLastUpdated = ref('');
const currentReaderRebuiltAt = ref('');
const paragraphs = ref<any[]>([]);
const proofreadSentences = computed(() => paragraphs.value.flatMap(p => p.sentences || []));
const proofreadHasPending=ref(false);
const isDesktopViewport=ref(window.innerWidth>768);
const headerToolsOpen=ref(window.innerWidth>768);
function onHeaderToolsToggle(event:Event){headerToolsOpen.value=(event.target as HTMLDetailsElement).open;syncReaderHeaderHeight();}
function allowProofreadLeave(course=courseStore.currentCourseId){
 return !(proofreadHasPending.value || hasPendingProofread(localStorage,course,currentSessionId.value)) || window.confirm('有未儲存草稿或本機寫入失敗。草稿會嘗試保留；若儲存失敗，請先複製文字或匯出。確定切換？');
}
function warnProofreadLeave(event:BeforeUnloadEvent){
 if(proofreadHasPending.value || hasPendingProofread(localStorage)){event.preventDefault();event.returnValue='';}
}
const proofreadMode = ref(new URLSearchParams(location.search).get('proofread') === '1');
const proofreadAudioError=ref('');
const proofreadPlayback=ref({loop:false,continuous:false});
let proofreadCurrent:any=null;
let proofreadEnd: number | null = null;
function playProofreadSentence(sentence: any) {
  playerStore.activeSentenceId=sentence.id;
  if(proofreadAudioError.value){(document.getElementById('audio-element') as HTMLAudioElement)?.load();}
  proofreadAudioError.value='';proofreadCurrent=sentence;
  seekToTime(sentence.start_time);
  proofreadEnd = sentence.end_time;
}
watch(() => playerStore.currentTime, time => {
  if (proofreadEnd !== null && time >= proofreadEnd) {
    proofreadEnd = null;
    if(proofreadPlayback.value.loop && proofreadCurrent)playProofreadSentence(proofreadCurrent);
    else if(proofreadPlayback.value.continuous && proofreadCurrent){
      const index=proofreadSentences.value.findIndex(s=>s.id===proofreadCurrent.id);
      const next=proofreadSentences.value[index+1];
      if(next && !next.playbackBlockedReason && Number.isFinite(next.start_time) && next.end_time>next.start_time)playProofreadSentence(next);else pauseMedia();
    }else pauseMedia();
  }
});
watch([proofreadMode, currentSessionId, () => courseStore.currentCourseId], () => {
  if (proofreadEnd !== null) pauseMedia();
  proofreadEnd = null;proofreadCurrent=null;proofreadPlayback.value={loop:false,continuous:false};proofreadAudioError.value='';
});
const expandedVerbatimParagraphs = ref<Record<string, boolean>>({});
const verseAnnotations = ref<Record<string, VerseAnnotation[]>>({});
const isLoading = ref(false);
const qaMarks = useQaMarks(()=>courseStore.currentCourseId,()=>currentSessionId.value,paragraphs,isLoading,()=>currentTocTree.value);
const sessionLoadError = ref<string | null>(null);
let sessionLoadToken = 0;
let courseLoadToken = 0;
let sessionAbort: AbortController | null = null;
let tocSeekTimer: ReturnType<typeof setTimeout> | null = null;
const isMediaPlaying = ref(false);
const mediaDuration = ref(0);
// 明確旗標：本講時長尚未確定（換講後等 session 資料／音訊 metadata），
// 不用 !mediaDuration 推斷「載入中」，避免 reload／換講閃假骨架。
const mediaDurationPending = ref(false);
// 明確旗標：本講（audio/mp3）已載入完成，但 session 資料本身沒有可用音檔 URL。
// 這不是載入中、也不是載入失敗，不用 !currentAudioUrl 推斷「失敗」。
const audioSourceMissing = ref(false);
// P0-1：精簡進度條上限用的音訊實際長度（載入 metadata 後填入，換講時歸零）。
const compactAudioDuration = ref(0);
const currentSpeaker = ref('');
let lastPersistedPosition = -1;
let loadedPlaybackIdentity: { courseId: string; sessionId: string } | null = null;
let pendingAudioRestoreCleanup: (() => void) | null = null;
let explicitZeroSeek = false;
// 課程沒有任何講次／逐字稿時為 true；此時閱讀區顯示空狀態而非載入不存在的講次。
const hasEmptyTranscript = ref(false);
let ytPlayer: any = null;
let ytTrackerInterval: any = null;
let ytPlayerInitInterval: any = null;
let ytPlayerSetupTimeout: ReturnType<typeof setTimeout> | null = null;
let isReaderDisposed = false;
let isInitialMounted = false;

const hasAnyVerbatim = computed(() =>
  paragraphs.value.some((p) => Array.isArray(p.verbatimSentences) && p.verbatimSentences.length > 0),
);

const isAllVerbatimExpanded = computed(() => {
  const withVerbatim = paragraphs.value.filter(
    (p) => Array.isArray(p.verbatimSentences) && p.verbatimSentences.length > 0,
  );
  return withVerbatim.length > 0 && withVerbatim.every((p) => Boolean(expandedVerbatimParagraphs.value[p.id]));
});

function updateMediaSessionMetadata() {
  const session = currentSessionInfo.value;
  if (!session) return;
  mediaSessionController.setMetadata({
    title: session.title || `第 ${currentSessionId.value} 講`,
    course: currentCourseTitle.value,
    speaker: currentSpeaker.value || currentCourseMaster.value,
  });
}

function updateMediaSessionPlayback() {
  mediaSessionController.updatePlayback({
    state: isMediaPlaying.value ? 'playing' : 'paused',
    currentTime: playerStore.currentTime,
    duration: mediaDuration.value,
    playbackRate: playerStore.playbackRate,
  });
}

function persistCurrentPlaybackPosition(force = false) {
  const position = playerStore.currentTime;
  const identity = loadedPlaybackIdentity;
  if (!identity || !Number.isFinite(position) || position < 0 || (position === 0 && !force)) return;
  if (!force && Math.abs(position - lastPersistedPosition) < 1) return;
  if (savePlaybackPosition(identity.courseId, identity.sessionId, position)) {
    lastPersistedPosition = position;
  }
}

function persistOnPageExit() {
  if (playerStore.currentTime === 0 && !explicitZeroSeek) return;
  persistCurrentPlaybackPosition(true);
}

function cancelPendingAudioRestore() {
  pendingAudioRestoreCleanup?.();
  pendingAudioRestoreCleanup = null;
}

function restoreAudioPosition(audio: HTMLAudioElement, position: number) {
  cancelPendingAudioRestore();
  if (!Number.isFinite(position) || position <= 0) return;
  const apply = () => {
    pendingAudioRestoreCleanup = null;
    const duration = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : position;
    const restored = Math.min(position, duration);
    try { audio.currentTime = restored; } catch { return; }
    playerStore.updateTime(restored);
    lastPersistedPosition = restored;
  };
  if (audio.readyState >= 1) apply();
  else {
    audio.addEventListener('loadedmetadata', apply, { once: true });
    pendingAudioRestoreCleanup = () => audio.removeEventListener('loadedmetadata', apply);
  }
}

function toggleVerbatimParagraph(paraId: string) {
  expandedVerbatimParagraphs.value = {
    ...expandedVerbatimParagraphs.value,
    [paraId]: !expandedVerbatimParagraphs.value[paraId],
  };
}

function toggleAllVerbatim() {
  const nextState = !isAllVerbatimExpanded.value;
  const nextMap: Record<string, boolean> = {};
  for (const p of paragraphs.value) {
    if (Array.isArray(p.verbatimSentences) && p.verbatimSentences.length > 0) {
      nextMap[p.id] = nextState;
    }
  }
  expandedVerbatimParagraphs.value = nextMap;
}

const totalSessionDuration = computed(() => {
  const all = paragraphs.value.flatMap(p => p.sentences);
  if (all.length === 0) return 0;
  return all[all.length - 1].end_time || 0;
});

// 監聽播放中當前句子變動，自動跟隨滾動畫面至視窗中央
watch(() => playerStore.activeSentenceId, (newId) => {
  if (!newId || playerStore.isUserScrolling || isAutoScrollFrozen()) return;
  const el = document.getElementById(newId);
  if (el) {
    scrollToTargetProgrammatic(el);
  }
});

// 監聽全文搜尋（同時穿透搜尋精煉講記與內嵌精校口語逐字稿）
watch(searchQuery, (newQ) => {
  const allSentences = paragraphs.value.flatMap((p) => [
    ...(p.sentences || []),
    ...(p.verbatimSentences || []),
  ]);
  searchMatches.value = searchSentences(allSentences, newQ);
  currentMatchIndex.value = 0;
  if (searchMatches.value.length > 0) {
    jumpToMatch(0);
  }
});

function jumpToMatch(index: number) {
  if (index < 0 || index >= searchMatches.value.length) return;
  currentMatchIndex.value = index;
  const match = searchMatches.value[index];
  // 若命中的句子位於某一段的精校口語逐字稿抽屜內，自動展開該段抽屜再滾動定位
  const parentPara = paragraphs.value.find((p) =>
    Array.isArray(p.verbatimSentences) &&
    p.verbatimSentences.some((vs: any) => vs.id === match.sentenceId),
  );
  if (parentPara && !expandedVerbatimParagraphs.value[parentPara.id]) {
    expandedVerbatimParagraphs.value = {
      ...expandedVerbatimParagraphs.value,
      [parentPara.id]: true,
    };
  }
  setTimeout(() => {
    const el = document.getElementById(match.sentenceId);
    if (el) {
      // 搜尋命中不是播放位置：主動進入手動捲離，讓浮動入口出現、下一句不會把畫面拉回播放處。
      // 關閉自動跟隨時本來就不跟隨，不該因此掛上「回到播放處」浮動入口。
      if (uiStore.autoFollow) playerStore.handleUserScroll();
      scrollToTargetProgrammatic(el);
    }
  }, 20);
}

function handleNextMatch() {
  const nextIdx = navigateMatch(searchMatches.value, currentMatchIndex.value, 'next');
  jumpToMatch(nextIdx);
}

function handlePrevMatch() {
  const prevIdx = navigateMatch(searchMatches.value, currentMatchIndex.value, 'prev');
  jumpToMatch(prevIdx);
}

function handleSearchKeydown(e: KeyboardEvent) {
  if (e.shiftKey) {
    handlePrevMatch();
  } else {
    handleNextMatch();
  }
}

// 講次切換
function goToPrevSession() {
  if (navInfo.value.hasPrev && navInfo.value.prev) {
    selectSession(navInfo.value.prev.id);
  }
}

function goToNextSession() {
  if (navInfo.value.hasNext && navInfo.value.next) {
    selectSession(navInfo.value.next.id);
  }
}

// 匯出 Markdown 筆記
function handleExportNotes() {
  const meta = {
    courseTitle: currentCourseTitle.value,
    sessionId: currentSessionId.value,
    sessionTitle: currentSessionInfo.value?.title || `第 ${currentSessionId.value} 講`,
    pageRange: currentSessionInfo.value?.page || '', url: window.location.href,
  };
  const md = formatMarkdownNotes(
    meta,
    annotationStore.corrections,
    annotationStore.notes
  );
  const filename = `${currentCourseTitle.value}_第${currentSessionId.value}講_研讀筆記.md`;
  downloadMarkdownFile(filename, md);
}

function handleDownloadTranscript() {
  if (isLoading.value) {
    uiStore.showToast('逐字稿尚未載入完成，請稍後再試。', 'warning');
    return;
  }
  if (paragraphs.value.length === 0) {
    uiStore.showToast('此講次尚無逐字稿可下載。', 'warning');
    return;
  }

  const sessionTitle = currentSessionInfo.value?.title || `第 ${currentSessionId.value} 講`;
  const content = formatTranscriptText(
    {
      courseTitle: currentCourseTitle.value,
      sessionId: currentSessionId.value,
      sessionTitle,
      pageRange: currentSessionInfo.value?.page || '', url: window.location.href,
      lastUpdated: currentLastUpdated.value,
      readerRebuiltAt: currentReaderRebuiltAt.value,
      transcriptStatus: currentTranscriptStatus.value,
      readerNotice: currentReaderNotice.value,
    },
    paragraphs.value,
    currentTranscriptOverview.value,
  );
  const filename = buildTranscriptFilename(currentCourseTitle.value, currentSessionId.value);
  downloadTranscriptFile(filename, content);
  uiStore.showToast(`已下載「${sessionTitle}」逐字稿。`, 'success');
}

// 播放/暫停雙模控制 (支援原生 Audio 與 YouTube Video)
function toggleMediaPlay() {
  if (adjudication.stopAudition()) return;
  if (activeMediaType.value === 'video/youtube') {
    if (isMediaPlaying.value) {
      pauseMedia();
    } else {
      playMedia();
    }
  } else {
    const audioEl = document.getElementById('audio-element') as HTMLAudioElement;
    if (audioEl) {
      if (audioEl.paused) audioEl.play().catch(() => {});
      else audioEl.pause();
    }
  }
}

function isSameAudioSrc(audioEl: HTMLAudioElement, url: string): boolean {
  if (!url) return false;
  const attr = audioEl.getAttribute('src');
  if (attr === url) return true;
  if (!audioEl.src) return false;
  try {
    return decodeURIComponent(audioEl.src) === decodeURIComponent(url);
  } catch {
    return audioEl.src.toLowerCase().includes(url.toLowerCase());
  }
}

function playMedia() {
  if (activeMediaType.value === 'audio/mp3') {
    const audioEl = document.getElementById('audio-element') as HTMLAudioElement;
    if (audioEl && currentAudioUrl.value) {
      isAudioLoading.value = true;
      if (!isSameAudioSrc(audioEl, currentAudioUrl.value)) {
        audioEl.src = currentAudioUrl.value;
        audioEl.load();
      }
      audioEl.play().then(() => { isAudioLoading.value = false; }).catch(() => {
        isAudioLoading.value = false;
        uiStore.showToast(audioUnavailableMessage.value, 'warning', 6000);
      });
    }
  }

  if (activeMediaType.value === 'video/youtube') {
    if (ytPlayer && typeof ytPlayer.playVideo === 'function') {
      try {
        if (!isMuted.value && typeof ytPlayer.unMute === 'function') ytPlayer.unMute();
        ytPlayer.playVideo();
      } catch (e) {}
    }
    const ytIframe = document.getElementById('youtube-iframe') as HTMLIFrameElement;
    if (ytIframe && ytIframe.contentWindow) {
      ytIframe.contentWindow.postMessage(
        JSON.stringify({ event: 'command', func: isMuted.value ? 'mute' : 'unMute', args: [] }),
        '*'
      );
      ytIframe.contentWindow.postMessage(
        JSON.stringify({ event: 'command', func: 'playVideo', args: [] }),
        '*'
      );
    }
    startYTTracker();
  }
  isMediaPlaying.value = true;
}

function pauseMedia() {
  if (activeMediaType.value === 'audio/mp3') {
    const audioEl = document.getElementById('audio-element') as HTMLAudioElement;
    if (audioEl) audioEl.pause();
  }

  if (activeMediaType.value === 'video/youtube') {
    if (ytPlayer && typeof ytPlayer.pauseVideo === 'function') {
      try {
        ytPlayer.pauseVideo();
      } catch (e) {}
    }
    const ytIframe = document.getElementById('youtube-iframe') as HTMLIFrameElement;
    if (ytIframe && ytIframe.contentWindow) {
      ytIframe.contentWindow.postMessage(
        JSON.stringify({ event: 'command', func: 'pauseVideo', args: [] }),
        '*'
      );
    }
    stopYTTracker();
  }
  isMediaPlaying.value = false;
}

function onSeekSliderChange(e: Event) {
  const target = e.target as HTMLInputElement;
  const time = parseFloat(target.value);
  seekToTime(time);
}

// P0-1：≤430px 精簡進度條。mp3 暫停中拖曳只定位、不自動播放（原生 audio chrome 的既定行為）；
// 播放中才沿用 seekToTime 的續播路徑。YouTube 課程照舊走 seekToTime。
function onCompactSeekInput(e: Event) {
  const target = e.target as HTMLInputElement;
  const time = parseFloat(target.value);
  if (!Number.isFinite(time)) return;
  if (activeMediaType.value !== 'audio/mp3') {
    seekToTime(time);
    return;
  }
  const audioEl = document.getElementById('audio-element') as HTMLAudioElement | null;
  if (audioEl && !audioEl.paused) {
    seekToTime(time);
    return;
  }
  if (isReaderDisposed) return;
  proofreadEnd = null;
  hasMediaEnded.value = false;
  playerStore.updateTime(time);
  explicitZeroSeek = Number(time) === 0;
  persistCurrentPlaybackPosition(true);
  if (audioEl && Number.isFinite(audioEl.duration) && audioEl.duration > 0) {
    try { audioEl.currentTime = Math.min(time, audioEl.duration); } catch { /* 媒體尚未就緒時忽略 */ }
  }
}

// 精簡進度條上限優先用音訊實際長度（載入後才知道），退回 session 時長。
function onCompactAudioMetadata(e: Event) {
  const el = e.target as HTMLAudioElement | null;
  // 換講後上一講殘留的 loadedmetadata 不能拿來當本講時長（會提前清掉新講的 skeleton）。
  if (el && currentAudioUrl.value && !isSameAudioSrc(el, currentAudioUrl.value)) return;
  const duration = el && Number.isFinite(el.duration) ? el.duration : 0;
  if (duration > 0) {
    compactAudioDuration.value = duration;
    mediaDurationPending.value = false;
  }
}

const compactSeekMax = computed(() => {
  const duration = compactAudioDuration.value || mediaDuration.value || 100;
  return Math.max(1, Math.round(duration));
});

// P0-1：≤430px 隱藏原生音訊控制條後，靜音／取消靜音由第二列左欄接手。
// 狀態存獨立 localStorage key（不動 ReaderPreferences 欄位契約），換講／reload 後保留。
const COMPACT_MUTE_KEY = 'transcriptions-reader:v1:compact-muted';
const isMuted = ref(false);

function applyMuteState() {
  const audioEl = document.getElementById('audio-element') as HTMLAudioElement | null;
  if (audioEl) audioEl.muted = isMuted.value;
  if (activeMediaType.value === 'video/youtube') {
    if (ytPlayer) {
      try {
        if (isMuted.value) {
          if (typeof ytPlayer.mute === 'function') ytPlayer.mute();
        } else if (typeof ytPlayer.unMute === 'function') ytPlayer.unMute();
      } catch (e) {}
    }
    const ytIframe = document.getElementById('youtube-iframe') as HTMLIFrameElement | null;
    if (ytIframe && ytIframe.contentWindow) {
      ytIframe.contentWindow.postMessage(
        JSON.stringify({ event: 'command', func: isMuted.value ? 'mute' : 'unMute', args: [] }),
        '*',
      );
    }
  }
}

function toggleMute() {
  isMuted.value = !isMuted.value;
  try { localStorage.setItem(COMPACT_MUTE_KEY, isMuted.value ? 'true' : 'false'); } catch { /* 隱私模式：僅記憶體狀態 */ }
  applyMuteState();
}

function restoreMuteState() {
  try { isMuted.value = localStorage.getItem(COMPACT_MUTE_KEY) === 'true'; } catch { isMuted.value = false; }
  applyMuteState();
}

function questionFor(questionId: string | null) {
  return currentDiscussionQuestions.value.find((question) => question.id === questionId) || null;
}

function isQuestionStart(paragraph: any) {
  const index = paragraphs.value.findIndex((item) => item.id === paragraph.id);
  return index === 0 || paragraphs.value[index - 1]?.questionId !== paragraph.questionId;
}

function seekToSentence(sentenceId: string) {
  const sentence = playerStore.sentences.find((item) => item.id === sentenceId);
  if (sentence) {
    playerStore.resetScrollLock();
    playerStore.activeSentenceId = sentence.id;
    seekToTime(sentence.start ?? sentence.start_time ?? 0);
    scrollToTargetProgrammatic(document.getElementById(sentence.id));
  }
}

async function handleCopyCitation(sentence: any) {
  const time = Number(sentence.start_time ?? sentence.start ?? 0);
  const relativeUrl = buildDeepLink(window.location.pathname + window.location.search, time, sentence.id) + window.location.hash;
  const url = new URL(relativeUrl, window.location.origin).toString();
  const text = formatSafeQuote({
    course: currentCourseTitle.value,
    session: currentSessionInfo.value?.displaySessionId || `第 ${currentSessionId.value} 講`,
    title: currentSessionInfo.value?.title,
    speaker: sentence.speaker || currentSpeaker.value,
    time, trustTier: currentTrustTier.value,
    text: sentence.text || '',
    url,
  });
  try {
    await navigator.clipboard.writeText(text);
    uiStore.showToast('已複製引用', 'success', 1800);
  } catch {
    const area = document.createElement('textarea');
    area.value = text; area.setAttribute('readonly', ''); area.style.position = 'fixed'; area.style.opacity = '0';
    document.body.appendChild(area); area.select();
    const copied = document.execCommand('copy'); area.remove();
    if (copied) uiStore.showToast('已複製引用', 'success', 1800);
    else uiStore.showToast('複製失敗，請手動複製引用文字', 'warning', 4000);
  }
}

function applyDeepLink() {
  const { time, sentenceId } = parseDeepLink(window.location.search);
  if (time === null && !sentenceId) return;
  const target = sentenceId ? playerStore.sentences.find((s) => s.id === sentenceId) : null;
  const segment = target || (time === null ? null : resolveSegmentAtTime(playerStore.sentences.map((s) => ({ id: s.id, start: s.start_time, end: s.end_time })), time));
  const targetTime = time ?? (segment ? playerStore.sentences.find((s) => s.id === segment.id)?.start_time : null);
  if (targetTime === null || targetTime === undefined) return;
  // A deep link must expose the linked sentence even when the reader was last
  // left in the condensed teacher-only view.
  scaffoldingReadingMode.value = 'full';
  cancelPendingAudioRestore();
  playerStore.updateTime(targetTime);
  if (activeMediaType.value === 'video/youtube') {
    youtubeRestoreStart.value = targetTime;
    youtubePendingStart.value = targetTime;
  }
  const audio = document.getElementById('audio-element') as HTMLAudioElement | null;
  if (audio && activeMediaType.value === 'audio/mp3') {
    restoreAudioPosition(audio, targetTime);
  }
  const id = segment?.id || target?.id;
  if (id) playerStore.activeSentenceId = id;
  if (id) setTimeout(() => scrollToTargetProgrammatic(document.getElementById(id), { forceInstant: true }), 50);
}

function setFloatingActionsCollapsed(value: boolean) {
  floatingActionsExpanded.value = !value;
  localStorage.setItem(FLOATING_ACTIONS_KEY, JSON.stringify(value));
}

function toggleFloatingActions() {
  setFloatingActionsCollapsed(floatingActionsExpanded.value);
}

// Escape（或任何收合）把選單隱藏後，若焦點還在選單內／已被丟回 body，退回展開鈕（focus restore）。
// 註：menu 節點以 hidden 保留，焦點留在被 hidden 的按鈕上瀏覽器會把它丟回 body，故兩者都要接。
watch(floatingActionsExpanded, (expanded) => {
  if (expanded) return;
  const active = document.activeElement as HTMLElement | null;
  const focusLost = !active || active === document.body || Boolean(active.closest?.('#floating-actions-menu'));
  if (focusLost) floatingActionsToggleRef.value?.focus();
});

let deepLinkSyncTimer: ReturnType<typeof setTimeout> | null = null;
watch(() => [playerStore.currentTime, playerStore.activeSentenceId], ([time, sentenceId]) => {
  if (isReaderDisposed || !isInitialMounted || isLoading.value || !Number.isFinite(time) || time < 0) return;
  if (deepLinkSyncTimer) clearTimeout(deepLinkSyncTimer);
  deepLinkSyncTimer = setTimeout(() => {
    if (isReaderDisposed) return;
    const url = new URL(window.location.href);
    url.searchParams.set('t', String(Math.floor(Number(time))));
    if (sentenceId) url.searchParams.set('segId', String(sentenceId));
    window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
    deepLinkSyncTimer = null;
  }, 500);
});

function seekParagraph(paragraph: any) {
  const firstSentence = paragraph.sentences?.[0];
  const targetTime = typeof paragraph.start === 'number'
    ? paragraph.start
    : (firstSentence?.start_time ?? firstSentence?.start ?? 0);
  if (firstSentence?.id) {
    playerStore.resetScrollLock();
    playerStore.activeSentenceId = firstSentence.id;
    scrollToTargetProgrammatic(document.getElementById(firstSentence.id));
  }
  seekToTime(targetTime);
}

function seekRelative(deltaSeconds: number) {
  const current = playerStore.currentTime || 0;
  const target = Math.max(0, current + deltaSeconds);
  seekToTime(target);
  uiStore.showToast(`${deltaSeconds > 0 ? '快進' : '倒退'} ${Math.abs(deltaSeconds)} 秒`, 'info', 1200);
}

// 音訊與影音跳轉 (同時支援 HTML5 Audio 與 YouTube Iframe API)
function seekToTime(time: number) {
  if (isReaderDisposed) return;
  proofreadEnd = null;
  adjudication.stopAudition();
  hasMediaEnded.value = false;
  playerStore.updateTime(time);
  explicitZeroSeek = Number(time) === 0;
  persistCurrentPlaybackPosition(true);
  if (activeMediaType.value === 'video/youtube') {
    youtubePendingStart.value = Math.max(0, Number(time) || 0);
  }

  
  // 1. 原生音訊跳轉播放 (僅針對 audio/mp3 課程，避免 video/youtube 依賴 Google Drive 產生 format error)
  if (activeMediaType.value === 'audio/mp3') {
    const audioEl = document.getElementById('audio-element') as HTMLAudioElement;
    if (audioEl && currentAudioUrl.value) {
      isAudioLoading.value = true;
      if (!isSameAudioSrc(audioEl, currentAudioUrl.value)) {
        audioEl.src = currentAudioUrl.value;
        audioEl.load();
      }
      seekAndPlayAudio(audioEl, time)
        .catch(() => {
          if(proofreadMode.value)proofreadAudioError.value=audioUnavailableMessage.value;
          uiStore.showToast(audioUnavailableMessage.value, 'warning', 6000);
        })
        .finally(() => { isAudioLoading.value = false; });
    }
  }

  // 2. YouTube 影音同步跳轉 (同時支援 YouTube API 物件與 postMessage 雙通道)
  if (activeMediaType.value === 'video/youtube') {
    if (ytPlayer && typeof ytPlayer.seekTo === 'function') {
      try {
        if (!isMuted.value && typeof ytPlayer.unMute === 'function') ytPlayer.unMute();
        ytPlayer.seekTo(time, true);
        ytPlayer.playVideo();
      } catch (e) {}
    }
    const ytIframe = document.getElementById('youtube-iframe') as HTMLIFrameElement;
    // Fallback for environments where the external IFrame API is unavailable:
    // let Vue update the iframe URL from this user-gesture path so YouTube
    // owns autoplay and audio initialization at the requested timestamp.
    if (ytIframe && (!(window as any).YT || !ytPlayer)) {
      youtubeAutoplayStart.value = Math.max(0, Math.floor(time));
    }
    if (ytIframe && ytIframe.contentWindow) {
      ytIframe.contentWindow.postMessage(
        JSON.stringify({
          event: 'command',
          func: isMuted.value ? 'mute' : 'unMute',
          args: [],
        }),
        '*'
      );
      ytIframe.contentWindow.postMessage(
        JSON.stringify({
          event: 'command',
          func: 'seekTo',
          args: [time, true],
        }),
        '*'
      );
      ytIframe.contentWindow.postMessage(
        JSON.stringify({
          event: 'command',
          func: 'playVideo',
          args: [],
        }),
        '*'
      );
    }
    startYTTracker();
  }
  isMediaPlaying.value = true;
}

// Delayed setup belongs to this reader; it must not restart polling after unmount.
function scheduleYouTubePlayerSetup() {
  if (isReaderDisposed) return;
  if (ytPlayerSetupTimeout !== null) clearTimeout(ytPlayerSetupTimeout);
  ytPlayerSetupTimeout = setTimeout(() => {
    ytPlayerSetupTimeout = null;
    setupYouTubePlayer();
  }, 100);
}

// YouTube Iframe API 初始化與時間追蹤
function setupYouTubePlayer() {
  if (isReaderDisposed || typeof window === 'undefined' || typeof document === 'undefined') return;

  // 1. 動態引入 YouTube IFrame API Script (若尚未引入)
  if (!(window as any).YT && !document.querySelector('script[data-youtube-iframe-api]')) {
    const tag = document.createElement('script');
    tag.src = 'https://www.youtube.com/iframe_api';
    tag.dataset.youtubeIframeApi = 'true';
    // Append directly to <head>; the bundle script may not have a usable
    // parent node in every production/runtime context.
    document.head.appendChild(tag);
  }

  const existingIframe = document.getElementById('youtube-iframe') as HTMLIFrameElement;

  // 2. 若播放器物件已存在且已綁定當前 DOM 中的 iframe，直接透過 cueVideoById 切換影片，絕不呼叫會自毀 DOM 的 destroy()
  if (
    ytPlayer &&
    typeof ytPlayer.cueVideoById === 'function' &&
    existingIframe &&
    (typeof ytPlayer.getIframe === 'function' ? ytPlayer.getIframe() === existingIframe : true)
  ) {
    if (currentYoutubeVideoId.value) {
      try {
        ytPlayer.cueVideoById(currentYoutubeVideoId.value);
        if (existingIframe.contentWindow) {
          existingIframe.contentWindow.postMessage(
            JSON.stringify({
              event: 'command',
              func: 'cueVideoById',
              args: [currentYoutubeVideoId.value],
            }),
            '*'
          );
        }
        if (youtubeRestoreStart.value !== null && typeof ytPlayer.seekTo === 'function') {
          ytPlayer.seekTo(youtubeRestoreStart.value, true);
        }
        if (typeof ytPlayer.setPlaybackRate === 'function') {
          ytPlayer.setPlaybackRate(playerStore.playbackRate);
        }
        return;
      } catch (e) {
        console.warn('ytPlayer.cueVideoById 失敗，重新綁定:', e);
      }
    }
  }

  if (existingIframe && existingIframe.contentWindow) {
    existingIframe.contentWindow.postMessage(JSON.stringify({ event: 'listening' }), '*');
  }

  if (ytPlayerInitInterval) {
    clearInterval(ytPlayerInitInterval);
    ytPlayerInitInterval = null;
  }

  let attempts = 0;
  ytPlayerInitInterval = setInterval(() => {
    attempts++;
    const iframe = document.getElementById('youtube-iframe');
    if (!iframe) {
      if (attempts > 50) {
        clearInterval(ytPlayerInitInterval);
        ytPlayerInitInterval = null;
      }
      return;
    }
    if ((window as any).YT && (window as any).YT.Player) {
      clearInterval(ytPlayerInitInterval);
      ytPlayerInitInterval = null;
      try {
        // 重要：絕對不可呼叫 ytPlayer.destroy()！YouTube API 的 destroy() 會執行 Node.removeChild 永久拔除 iframe！
        ytPlayer = new (window as any).YT.Player('youtube-iframe', {
          events: {
            onReady: (e: any) => {
              const dur = e.target.getDuration();
              if (dur && dur > 0) {
                mediaDuration.value = dur;
                mediaDurationPending.value = false;
              }
              if (typeof e.target.setPlaybackRate === 'function') {
                try { e.target.setPlaybackRate(playerStore.playbackRate); } catch (error) {}
              }
              // 靜音偏好也要在 YT player ready 時接手（agy P2：否則 reload 後直接點 iframe 內建播放會漏套靜音）。
              if (isMuted.value && typeof e.target.mute === 'function') {
                try { e.target.mute(); } catch (error) {}
              }
              if (youtubeRestoreStart.value !== null && typeof e.target.seekTo === 'function') {
                try { e.target.seekTo(youtubeRestoreStart.value, true); } catch (error) {}
              }
            },
            onStateChange: (e: any) => {
              // 1: PLAYING, 2: PAUSED, 0: ENDED
              if (e.data === 1) {
                hasMediaEnded.value = false;
                isMediaPlaying.value = true;
                startYTTracker();
              } else if (e.data === 2 || e.data === 0) {
                hasMediaEnded.value = e.data === 0;
                isMediaPlaying.value = false;
                stopYTTracker();
              }
            },
          },
        });
      } catch (err) {
        console.warn('YT.Player 初始化失敗:', err);
      }
    } else if (attempts > 50) {
      clearInterval(ytPlayerInitInterval);
      ytPlayerInitInterval = null;
    }
  }, 100);
}

function acceptYoutubeTime(time: number): boolean {
  const pending = youtubePendingStart.value;
  if (pending !== null) {
    if (Math.abs(time - pending) > 0.75) return false;
    youtubePendingStart.value = null;
  }
  return true;
}

function startYTTracker() {
  stopYTTracker();
  ytTrackerInterval = setInterval(() => {
    if (ytPlayer && typeof ytPlayer.getCurrentTime === 'function') {
      try {
        const t = ytPlayer.getCurrentTime();
        if (typeof t === 'number' && !isNaN(t)) {
          if (acceptYoutubeTime(t)) {
            playerStore.updateTime(t);
            persistCurrentPlaybackPosition();
          }
        }
        const d = ytPlayer.getDuration();
        if (d && !isNaN(d) && d > 0) {
          mediaDuration.value = d;
        }
      } catch (e) {}
    }
  }, 250);
}

function stopYTTracker() {
  if (ytTrackerInterval) {
    clearInterval(ytTrackerInterval);
    ytTrackerInterval = null;
  }
}

function onYouTubeMessage(event: MessageEvent) {
  const iframe = document.getElementById('youtube-iframe') as HTMLIFrameElement | null;
  if (!iframe || event.source !== iframe.contentWindow || event.origin !== 'https://www.youtube.com') return;
  try {
    const data = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
    if (!data) return;
    if (data.event === 'infoDelivery' && data.info) {
      if (typeof data.info.currentTime === 'number') {
        if (acceptYoutubeTime(data.info.currentTime)) {
          playerStore.updateTime(data.info.currentTime);
          persistCurrentPlaybackPosition();
        }
      }
      if (typeof data.info.duration === 'number' && data.info.duration > 0) {
        mediaDuration.value = data.info.duration;
        mediaDurationPending.value = false;
      }
      if (typeof data.info.playerState === 'number') {
        hasMediaEnded.value = data.info.playerState === 0;
        isMediaPlaying.value = (data.info.playerState === 1);
        if (data.info.playerState === 1) startYTTracker();
        else stopYTTracker();
      }
    } else if (data.event === 'onStateChange') {
      hasMediaEnded.value = data.info === 0;
      isMediaPlaying.value = (data.info === 1);
      if (data.info === 1) startYTTracker();
      else stopYTTracker();
    }
  } catch (e) {}
}

// 科判跳轉 (跨講或本講時間戳)
function handleTOCSeek(targetSession: string, timestamp: number) {
  if (targetSession && targetSession !== currentSessionId.value) {
    const courseId = courseStore.currentCourseId;
    const loading = loadSession(targetSession);
    const token = sessionLoadToken;
    loading.then(() => {
      if (isReaderDisposed || token !== sessionLoadToken || courseId !== courseStore.currentCourseId) return;
      if (typeof timestamp === 'number' && timestamp >= 0) {
        if (tocSeekTimer !== null) clearTimeout(tocSeekTimer);
        tocSeekTimer = setTimeout(() => {
          if (!isReaderDisposed && token === sessionLoadToken && courseId === courseStore.currentCourseId) seekToTimeFromNavigation(timestamp);
        }, 200);
      }
    });
  } else if (typeof timestamp === 'number' && timestamp >= 0) {
    seekToTimeFromNavigation(timestamp);
  }
}

// 觸控長按事件 (行動端)
function handleSentenceTouchStart(e: TouchEvent, s: any) {
  touchTimer = setTimeout(() => {
    const touch = e.touches[0];
    touchMenu.value = {
      visible: true,
      x: touch.clientX,
      y: touch.clientY,
      sentence: s,
    };
  }, 500);
}

function handleSentenceTouchEnd() {
  if (touchTimer) {
    clearTimeout(touchTimer);
    touchTimer = null;
  }
}

function handleTouchPlay() {
  if (touchMenu.value.sentence) {
    handleSentenceClick(touchMenu.value.sentence);
  }
  touchMenu.value.visible = false;
}

function handleTouchEdit() {
  if (touchMenu.value.sentence) {
    openSentenceEditor(touchMenu.value.sentence);
  }
  touchMenu.value.visible = false;
}

function handleTouchCopy() {
  if (touchMenu.value.sentence) {
    void handleCopyCitation(touchMenu.value.sentence);
  }
  touchMenu.value.visible = false;
}

// 側欄拖曳調整
let isResizing = false;
function startResizing(e: MouseEvent) {
  isResizing = true;
  document.addEventListener('mousemove', onResizing);
  document.addEventListener('mouseup', stopResizing);
}

function onResizing(e: MouseEvent) {
  if (!isResizing) return;
  const newWidth = Math.min(Math.max(e.clientX, 200), 500);
  sidebarWidth.value = newWidth;
}

function stopResizing() {
  isResizing = false;
  document.removeEventListener('mousemove', onResizing);
  document.removeEventListener('mouseup', stopResizing);
}

// 全域快捷鍵
function setupKeyboardShortcuts() {
  window.addEventListener('keydown', (e: KeyboardEvent) => {
    // AI 建議面板取得焦點時，j/k/a/r/u 由面板處理，全域快捷鍵不攔截。
    const target = e.target as HTMLElement | null;
    if (target && typeof target.closest === 'function' && target.closest('[data-testid="suggestion-panel"]')) return;
    handleGlobalKeyDown(e, {
      onTogglePlay: () => {
        toggleMediaPlay();
      },
      onSeekBackward: (sec = 10) => {
        seekRelative(-sec);
      },
      onSeekForward: (sec = 10) => {
        seekRelative(sec);
      },
      onToggleSidebar: () => toggleSidebar(),
      onCloseModal: () => {
        isSyncModalOpen.value = false;
        isReviewModalOpen.value = false;
        isOverviewModalOpen.value = false;
        isStudyGuideOpen.value = false;
        touchMenu.value.visible = false;
        floatingActionsExpanded.value = false;
        annotationStore.closeEditor();
        uiStore.closeAllDrawers();
      },
      onFocusSearch: () => {
        searchInputRef.value?.focus();
        searchInputRef.value?.select();
      },
      onToggleStudyGuide: () => {
        toggleStudyGuideDrawer();
      },
    });
  });
}

function isEventInsideSidebar(e?: Event): boolean {
  const target = e?.target as HTMLElement | null;
  return Boolean(target && typeof target.closest === 'function' && target.closest('.sidebar'));
}

const SCROLL_GESTURE_KEYS = new Set(['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' ', 'Spacebar']);

function onScrollGestureKey(e: KeyboardEvent) {
  // 已被快捷鍵消費的事件（例如 Space 切換播放時 preventDefault）不算捲動手勢，
  // 否則平滑捲動期間補送的 scroll 事件會繞過抑制窗口，永久解除自動跟隨。
  if (e.defaultPrevented) return;
  // 在文字輸入／可編輯範圍內用的方向鍵是編輯鍵，不是視窗捲動鍵。
  const target = e.target as HTMLElement | null;
  if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)) return;
  if (SCROLL_GESTURE_KEYS.has(e.key)) markUserGesture();
}

const INTERACTIVE_SELECTOR = 'button, a, input, textarea, select, label, summary, [role="button"], [contenteditable="true"]';

function onPointerGesture(e: PointerEvent) {
  // 側欄內點擊（目錄樹、側欄捲動條）與主視窗捲動無關，不得提前解除主視窗的程式捲動抑制窗口；
  // 與 onUserScroll 的 isEventInsideSidebar(e) 排除對齊。
  if (isEventInsideSidebar(e)) return;
  // 只有「非互動區域」的 pointerdown（例如拖曳捲軸、點空白處）才算手勢；
  // 點按鈕（回到播放處、TOC 錨點、展開選單）本身會觸發程式捲動，不能解除抑制窗口。
  const target = e.target as Element | null;
  if (target && typeof target.closest === 'function' && target.closest(INTERACTIVE_SELECTOR)) return;
  markUserGesture();
}

function onUserScroll(e?: Event) {
  if (isEventInsideSidebar(e)) return;
  if (!uiStore.autoFollow) return;
  if (isAutoScrollFrozen()) return;
  // 程式主動捲動（自動跟隨／TOC 錨點／深連結）也會送出 window scroll，不能誤判為手動捲離；
  // wheel／touchmove 永遠是真實使用者手勢，不受抑制窗口影響。
  if (e?.type === 'scroll' && isProgrammaticScrollWindow()) return;
  playerStore.handleUserScroll();
}

function syncReaderHeaderHeight() {
  isDesktopViewport.value=window.innerWidth>768;
  if(isDesktopViewport.value)headerToolsOpen.value=true;
  const header = document.querySelector('.mobile-reader-header');
  if (header) document.documentElement.style.setProperty('--reader-header-height', `${header.getBoundingClientRect().height}px`);
}

function onSessionHashChange() {
  if (isReaderDisposed) return;
  const hash = window.location.hash.replace('#session-', '').replace('#', '');
  if (hash && hash !== currentSessionId.value) void loadSession(hash);
}

// Keep the complete mount task owned by this reader, including asynchronous
// approval/timing verification. Consumers can await it before releasing mocks.
let initialReaderLoad: Promise<void> = Promise.resolve();
onMounted(() => {
  initialReaderLoad = initializeReader();
  return initialReaderLoad;
});

async function initializeReader() {
  document.body.setAttribute('data-theme', uiStore.theme);
  syncReaderHeaderHeight();
  setupKeyboardShortcuts();
  window.addEventListener('scroll', onUserScroll, { passive: true });
  window.addEventListener('wheel', onUserScroll, { passive: true });
  window.addEventListener('touchmove', onUserScroll, { passive: true });
  // 真實手勢（鍵盤捲動鍵、捲軸拖曳）要立即解除程式捲動抑制窗口，否則 900ms 內的捲動會被吞掉。
  window.addEventListener('keydown', onScrollGestureKey, { passive: true });
  window.addEventListener('pointerdown', onPointerGesture, { passive: true });
  window.addEventListener('resize', syncReaderHeaderHeight);
  window.addEventListener('message', onYouTubeMessage);
  window.addEventListener('pagehide', persistOnPageExit);
  window.addEventListener('beforeunload',warnProofreadLeave);

  // 支援 URL 參數 ?course=shi-liang-lun-er
  if (typeof window !== 'undefined') {
    const urlParams = new URLSearchParams(window.location.search);
    const courseParam = urlParams.get('course');
    if (courseParam && courseStore.catalog.some((c: any) => c.id === courseParam)) {
      courseStore.currentCourseId = courseParam;
      // 深連結進入也要記錄最近觀看（Codex review 2026-11-24）
      recordRecentCourse(courseParam);
    } else {
      isCourseChooserOpen.value = true;
      loadRecentCourses();
      return;
    }
  }

  suggestionFetchEnabled.value = true;

  const mountedCourseId = courseStore.currentCourseId;
  const mountedCourseLoad = loadRealCourseData();
  const mountedCourseToken = courseLoadToken;
  await mountedCourseLoad;
  if (isReaderDisposed || mountedCourseToken !== courseLoadToken || mountedCourseId !== courseStore.currentCourseId) return;

  window.addEventListener('hashchange', onSessionHashChange);

  const initialHash = window.location.hash.replace('#session-', '').replace('#', '');
  // 僅以 course.json 的 sessions 為準；絕不臆造寫死的講次編號（例如舊版的 '02A'），
  // 否則會載入不存在的講次而產生「幽靈講次」。
  const defaultFirst = courseStore.sessions[0]?.id || '';
  const targetId = initialHash || defaultFirst;
  if (!targetId) {
    // 本課程尚無逐字稿：不呼叫 loadSession，直接顯示空狀態。
    showEmptyTranscriptState();
    if (!isReaderDisposed) isInitialMounted = true;
    return;
  }
  // Course bootstrap is complete: live navigation must stay enabled even if
  // another request supersedes the initial session before it finishes.
  isInitialMounted = true;
  const initialCourseId = courseStore.currentCourseId;
  // 首次載入保留 t/segId，讓 applyDeepLink 能讀到深連結參數（換講才清除）。
  const initialLoad = loadSession(targetId, { preserveTimeLink: true });
  const initialLoadToken = sessionLoadToken;
  await initialLoad;
  if (isReaderDisposed || initialLoadToken !== sessionLoadToken || initialCourseId !== courseStore.currentCourseId) return;
  applyDeepLink();
  try { floatingActionsExpanded.value = JSON.parse(localStorage.getItem(FLOATING_ACTIONS_KEY) || 'true') === false; } catch { floatingActionsExpanded.value = false; }
  restoreMuteState();
  if (!isReaderDisposed) isInitialMounted = true;
}

onUnmounted(() => {
  window.removeEventListener('beforeunload',warnProofreadLeave);
  isReaderDisposed = true;
  ++sessionLoadToken;
  ++courseLoadToken;
  sessionAbort?.abort();
  readerAbort.abort();
  resourceCache.clear();
  window.removeEventListener('hashchange', onSessionHashChange);
  if (deepLinkSyncTimer !== null) clearTimeout(deepLinkSyncTimer);
  if (tocSeekTimer !== null) clearTimeout(tocSeekTimer);
  deepLinkSyncTimer = null;
  tocSeekTimer = null;
  cancelPendingAudioRestore();
  persistCurrentPlaybackPosition(true);
  mediaSessionController.dispose();
  if (ytPlayerSetupTimeout !== null) {
    clearTimeout(ytPlayerSetupTimeout);
    ytPlayerSetupTimeout = null;
  }
  window.removeEventListener('scroll', onUserScroll);
  window.removeEventListener('wheel', onUserScroll);
  window.removeEventListener('touchmove', onUserScroll);
  window.removeEventListener('keydown', onScrollGestureKey);
  window.removeEventListener('pointerdown', onPointerGesture);
  window.removeEventListener('resize', syncReaderHeaderHeight);
  window.removeEventListener('message', onYouTubeMessage);
  window.removeEventListener('pagehide', persistOnPageExit);
  stopYTTracker();
  if (ytPlayerInitInterval) {
    clearInterval(ytPlayerInitInterval);
    ytPlayerInitInterval = null;
  }
  isInitialMounted = false;
});

// 課程沒有任何講次／逐字稿時的閱讀區空狀態。
// 不寫入 URL hash，避免產生指向不存在講次的 #session-XX。
function showEmptyTranscriptState() {
  if (isReaderDisposed) return;
  hasEmptyTranscript.value = true;
  sessionLoadError.value = null;
  isLoading.value = false;
  mediaDurationPending.value = false;
  audioSourceMissing.value = false;
  currentSessionId.value = '';
  playerStore.resetScrollLock();
  // 清空段落會讓頁面高度歸零、瀏覽器 clamp scrollY 並送出 window scroll，不能當成手動捲離。
  markProgrammaticScroll(300);
  paragraphs.value = [];
  playerStore.setSentences([]);
  currentAudioUrl.value = '';
  currentYoutubeVideoId.value = '';
  currentLastUpdated.value = '';
  currentReaderNotice.value = '';
  currentTranscriptOverview.value = null;
  sourceOutline.value = null;
}

async function loadRealCourseData() {
  if (isReaderDisposed) return;
  const courseToken = ++courseLoadToken;
  const courseId = courseStore.currentCourseId;
  const isCurrent = () => !isReaderDisposed && courseToken === courseLoadToken && courseId === courseStore.currentCourseId;
  const baseUrl = import.meta.env.BASE_URL || '/';
  const cPath = courseStore.currentCoursePath;
  try {
    const [data, tocData] = await Promise.all([
      resourceCache.get<any>(`${baseUrl}${cPath}/course.json`),
      resourceCache.get<any>(`${baseUrl}${cPath}/toc.json`).catch(() => null),
    ]);
    if (!isCurrent()) return;
    if (data) {
      currentPublicationState.value = data.transcriptPublicationState || '';
      currentCourseStudyGuides.value = Array.isArray(data.studyGuides) ? data.studyGuides : null;
      const sessions = [
        ...(data.sessions || []),
        ...(data.pendingSessions || []).map((session: any) => ({
          ...session,
          pendingTranscript: true,
        })),
      ].map((s: any) => ({
        id: s.sessionId,
        displaySessionId: s.displaySessionId || s.sessionId,
        displayOrder: typeof s.displayOrder === 'number' && Number.isFinite(s.displayOrder) ? s.displayOrder : undefined,
        title: s.title || `第 ${s.sessionId} 講`,
        page: s.pageRange || '',
        summary: s.summary || '',
        date: s.date || '',
        lastUpdated: s.lastUpdated || '',
        transcriptStatus: s.transcriptStatus, qualityTier: s.qualityTier, trustTier: s.trustTier, reviewStatus: s.reviewStatus, status: s.status, transcriptPublicationState: s.transcriptPublicationState, publicationState: s.publicationState,
        mediaType: s.mediaType || '',
        jsonUrl: s.jsonUrl,
        audioUrl: s.audioUrl,
        youtubeVideoId: s.youtubeVideoId,
        youtubeUrl: s.youtubeUrl,
        pendingTranscript: Boolean(s.pendingTranscript),
        sourceRebuildPage: s.sourceRebuildPage,
        sourceRebuildStatus: s.sourceRebuildStatus,
        sourceRebuildInReader: s.sourceRebuildInReader,
        audioCalibrationOverlay: s.audioCalibrationOverlay,
        audioCalibrationOverlayDigest: s.audioCalibrationOverlayDigest,
      }));
      courseStore.setSessions(sessions);
    }
    if (tocData) courseStore.setTOC(tocData);
  } catch (err) {
    if (!isCurrent()) return;
    console.error('載入課程基本資料失敗:', err);
    sessionLoadError.value = '課程資料載入失敗，未顯示其他課程內容。請檢查網路後重試。';
  }
}

// 監聽課程切換：動態切換課程目錄、同步 URL 參數並載入該課程第一講 (初次載入由 onMounted 負責，防止 Hash 競態覆寫)
let revertingProofreadCourse=false;
watch(() => courseStore.currentCourseId, async (newCourseId, oldCourseId) => {
  if(revertingProofreadCourse){revertingProofreadCourse=false;return;}
  if (!isInitialMounted) return;
  if (newCourseId === oldCourseId) return;
  if(!allowProofreadLeave(oldCourseId)){revertingProofreadCourse=true;courseStore.currentCourseId=oldCourseId;return;}
  proofreadHasPending.value=false;
  // 切換課程也記錄最近觀看（Codex review 2026-11-24）
  recordRecentCourse(newCourseId);
  if (typeof window !== 'undefined') {
    const url = new URL(window.location.href);
    url.searchParams.set('course', newCourseId);
    window.history.replaceState({}, '', url.toString());
  }
  const courseLoad = loadRealCourseData();
  const transitionToken = courseLoadToken;
  await courseLoad;
  if (isReaderDisposed || transitionToken !== courseLoadToken || newCourseId !== courseStore.currentCourseId) return;
  // 若是「返回上次閱讀」跨課還原：優先還原到原講次（僅當該講存在，絕不臆造）。
  const restoreSessionId = pendingRestoreSessionId.value;
  pendingRestoreSessionId.value = null;
  const firstSession =
    (restoreSessionId && courseStore.sessions.some((s) => s.id === restoreSessionId)
      ? restoreSessionId
      : courseStore.sessions[0]?.id) || '';
  if (!firstSession) {
    // 本課程尚無逐字稿：不呼叫 loadSession，直接顯示空狀態。
    showEmptyTranscriptState();
    return;
  }
  // The course transition already checked the outgoing course before changing identity.
  await loadSession(firstSession,{skipProofreadGuard:true});
});

async function loadSession(sessionId: string,options:{skipProofreadGuard?:boolean,preserveTimeLink?:boolean}={}) {
  if (isReaderDisposed) return;
  if(!options.skipProofreadGuard && sessionId!==currentSessionId.value && !allowProofreadLeave())return;
  proofreadHasPending.value=false;
  // 換講／換課：手動捲離狀態改為持久後，必須在新講開始時明確回到「跟隨中」，
  // 否則新講一載入就停在 detached（浮動入口常駐、自動跟隨失效）。
  playerStore.resetScrollLock();
  persistCurrentPlaybackPosition(true);
  cancelPendingAudioRestore();
  const targetCourseId = courseStore.currentCourseId;
  loadedPlaybackIdentity = null;
  const loadToken = ++sessionLoadToken;
  if (deepLinkSyncTimer !== null) clearTimeout(deepLinkSyncTimer);
  deepLinkSyncTimer = null;
  sessionAbort?.abort();
  const controller = sessionAbort = new AbortController();
  const isCurrentLoad = () => !isReaderDisposed && loadToken === sessionLoadToken && targetCourseId === courseStore.currentCourseId;
  sessionLoadError.value = null;
  mediaDuration.value = 0;
  compactAudioDuration.value = 0;
  audioLoadFailed.value = false;
  mediaDurationPending.value = true;
  audioSourceMissing.value = false;
  // 換講清除上一講的 t/segId 殘留（首次載入由 applyDeepLink 使用，保留）。
  if (!options.preserveTimeLink && typeof window !== 'undefined') {
    const url = new URL(window.location.href);
    if (url.searchParams.has('t') || url.searchParams.has('segId')) {
      url.searchParams.delete('t');
      url.searchParams.delete('segId');
      window.history.replaceState({}, '', url.toString());
    }
  }
  // UX Stage 1 (Q1): never keep the previous session's text on screen
  // under a new title while loading or after a failed load.
  // 清空段落造成高度收縮與 scrollY clamp，抑制這段 window scroll，避免誤判為手動捲離。
  markProgrammaticScroll(300);
  paragraphs.value = [];
  currentTranscriptOverview.value = null;
  sourceOutline.value = null;
  currentStudyScaffolding.value = null;
  currentDiscussionQuestions.value = [];
  hasEmptyTranscript.value = false;
  currentTocProjection.value = null;
  lastReadingPoint.value = { courseId: courseStore.currentCourseId, sessionId };
  currentReaderNotice.value = '';
  currentReaderRebuiltAt.value = '';
  currentVerbatimLabel.value = '';
  currentSpeaker.value = '';
  currentQualityReviewUrl.value = '';
  hasMediaEnded.value = false;
  stopYTTracker();
  youtubePendingStart.value = null;
  youtubeAutoplayStart.value = null;
  youtubeRestoreStart.value = null;
  explicitZeroSeek = false;
  playerStore.setSentences([]);
  // 播放器骨架：換講後不顯示上一講的時間與時長。
  playerStore.updateTime(0);
  currentSessionId.value = sessionId;
  window.location.hash = `session-${sessionId}`;
  isLoading.value = true;
  currentTranscriptOverview.value = null;

  const pendingSession = courseStore.sessions.find(
    (session) => session.id === sessionId && session.pendingTranscript,
  );
  if (pendingSession) {
    sourceOutline.value = null;
    verseAnnotations.value = {};
    currentAudioUrl.value = pendingSession.audioUrl || '';
    currentYoutubeVideoId.value = pendingSession.youtubeVideoId || '';
    currentSpeaker.value = currentCourseMaster.value;
    currentLastUpdated.value = pendingSession.lastUpdated || '';
    currentAgentReviewStatus.value = '';
    currentAgentReviewedCount.value = 0;
    currentAgentUncertainCount.value = 0;
    currentDiscussionQuestions.value = [];
    currentTranscriptOverview.value = null;
    paragraphs.value = [];
    mediaDuration.value = 0;
    // mediaType 可能未指定（會回退到課程設定），一律用實際生效的 activeMediaType 判定。
    audioSourceMissing.value = activeMediaType.value === 'audio/mp3' && !currentAudioUrl.value;
    // 待逐字稿講次不會掛載媒體（沒有音訊／影片可載），不會有人回報時長，骨架不應卡住。
    mediaDurationPending.value = false;
    isMediaPlaying.value = false;
    const pendingPosition = loadPlaybackPosition(targetCourseId, sessionId);
    if (pendingPosition > 0) playerStore.updateTime(pendingPosition);
    loadedPlaybackIdentity = { courseId: targetCourseId, sessionId };
    youtubeRestoreStart.value = pendingSession.mediaType === 'video/youtube' && pendingPosition > 0
      ? pendingPosition : null;
    youtubePendingStart.value = youtubeRestoreStart.value;
    updateMediaSessionMetadata();
    annotationStore.loadSessionAnnotations(sessionId);
    isLoading.value = false;
    if (pendingSession.mediaType === 'video/youtube') {
      scheduleYouTubePlayerSetup();
    }
    return;
  }

    const baseUrl = import.meta.env.BASE_URL || '/';
    const cPath = courseStore.currentCoursePath;
    try {
      const url = `${baseUrl}${cPath}/sessions/session_${sessionId}.json`;
    const sessionInfo = currentSessionInfo.value;
    const rebuildUrl = currentRebuildUrl.value;
    const useRebuild = sessionInfo?.sourceRebuildInReader && rebuildUrl;
    const sourceText = useRebuild
      ? await fetch(url, { cache: 'no-store', signal: controller.signal }).then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.text();
      })
      : null;
    let data = sourceText !== null
      ? JSON.parse(sourceText)
      : await resourceCache.get<any>(url);
    if (!isCurrentLoad()) return;
    let rebuildFailed = false;
    if (useRebuild) {
      try {
        const rebuildResponse = await fetch(rebuildUrl.replace(/\.html$/, '.json'), { cache: 'no-store', signal: controller.signal });
        if (!rebuildResponse.ok) throw new Error(`HTTP ${rebuildResponse.status}`);
        const publicationText = await rebuildResponse.text();
        if (!isCurrentLoad()) return;
        data = await projectApprovedRebuild(sourceText, JSON.parse(publicationText));
        if (!isCurrentLoad()) return;
        if (sessionInfo?.audioCalibrationOverlay) {
          try {
            const timingResponse = await fetch(`${baseUrl}${cPath}/${sessionInfo.audioCalibrationOverlay}`, { cache: 'no-store', signal: controller.signal });
            if (!timingResponse.ok) throw new Error(`HTTP ${timingResponse.status}`);
            if (!isCurrentLoad()) return;
            const timingText = await timingResponse.text();
            if (!isCurrentLoad()) return;
            data = await applyTimingOverlay(data, sourceText, publicationText, timingText, sessionInfo.audioCalibrationOverlayDigest);
          } catch (timingError) {
            if (!isCurrentLoad()) return;
            data.qualityReview.readerNotice += ' 時間校準載入或版本驗證失敗，已保留原時間。';
            console.warn('時間校準驗證失敗:', timingError);
          }
        }
      } catch (error) {
        if (!isCurrentLoad()) return;
        rebuildFailed = true;
        console.warn('重整版驗證失敗，保留原稿:', error);
      }
    }
    if (!isCurrentLoad()) return;
    currentReaderRebuiltAt.value = data.readerRebuiltAt || '';
    const outlinePromise = data.sourceOutlineId
      ? resourceCache.get<any>(`${baseUrl}${cPath}/source_outlines/${data.sourceOutlineId}.json`).catch((outlineError) => {
        console.warn('原始課程提綱載入失敗，保留逐字稿顯示:', outlineError);
        return null;
      })
      : Promise.resolve(null);
    const versePromise = resourceCache.get<any>(`${baseUrl}${cPath}/verse_annotations.json`).catch((verseError) => {
      console.warn('偈頌標註載入失敗，保留一般逐字稿顯示:', verseError);
      return null;
    });
    const [outlineData, verseData] = await Promise.all([outlinePromise, versePromise]);
    if (!isCurrentLoad()) return;
    sourceOutline.value = outlineData;
    verseAnnotations.value = {};
    if (verseData) {
      const annotations = selectVerseAnnotations(verseData, sessionId);
      for (const item of annotations) {
        (verseAnnotations.value[item.sentenceId] ||= []).push(item);
      }
    }
    currentAudioUrl.value = data.audioUrl || '';
    audioSourceMissing.value = activeMediaType.value === 'audio/mp3' && !currentAudioUrl.value;
    currentYoutubeVideoId.value = data.youtubeVideoId || '';
    currentSpeaker.value = data.paragraphs?.find((p: any) => p.speaker)?.speaker || currentCourseMaster.value;
    currentLastUpdated.value = data.lastUpdated || '';
    currentAgentReviewStatus.value = data._meta?.agentReviewStatus || '';
    currentAgentReviewedCount.value = data._meta?.agentReviewTotalSentences
      ? data._meta.agentReviewTotalSentences - (data._meta.agentReviewUncertainSentences || 0)
      : 0;
    currentAgentUncertainCount.value = data._meta?.agentReviewHumanNeededSentences ?? data._meta?.agentReviewUncertainSentences ?? 0;
    currentDiscussionQuestions.value = Array.isArray(data.discussionQuestions) ? data.discussionQuestions : [];
    currentStudyScaffolding.value = data.studyScaffolding || null;
    currentTranscriptOverview.value = buildTranscriptOverview(data, currentSessionInfo.value || {});
    currentTocProjection.value = sessionTocProjection(data.qualityReview,sessionId);
    currentReaderNotice.value = typeof data.qualityReview?.readerNotice === 'string'
      ? data.qualityReview.readerNotice.trim() : '';
    if (rebuildFailed) currentReaderNotice.value = '重整版暫時無法載入或來源版本不符，目前顯示原稿。請重新整理，或開啟下方重整版對照。';
    currentVerbatimLabel.value = typeof data.qualityReview?.verbatimLabel === 'string'
      ? data.qualityReview.verbatimLabel.trim() : '';
    const reviewPage = data.qualityReview?.reviewPage;
    currentQualityReviewUrl.value = typeof reviewPage === 'string'
      && /^lecture_[0-9]+[AB]?_quality_review\.html$/.test(reviewPage)
      ? `${baseUrl}${cPath}/publications/${reviewPage}` : '';

    let sentCounter = 0;
    let verbatimCounter = 0;
    expandedVerbatimParagraphs.value = {};
    const usedAnchorKeys = new Set<string>();
    const parsedParagraphs = (data.paragraphs || []).map((p: any) => {
      const firstStart = p.sentences?.[0]?.start ?? p.sentences?.[0]?.start_time ?? 0;
      const rawAnchor = findTOCNodeAtParagraphStart(firstStart, sessionId, 2);
      const qObj = questionFor(p.questionId || null);
      let anchorNode: any = null;
      if (rawAnchor) {
        const key = `${rawAnchor.title}@${rawAnchor.timestamp}`;
        if (
          !usedAnchorKeys.has(key) &&
          rawAnchor.title !== p.heading &&
          rawAnchor.title !== qObj?.displayQuestion &&
          rawAnchor.title !== qObj?.question
        ) {
          usedAnchorKeys.add(key);
          anchorNode = rawAnchor;
        }
      }
      const paraId = p.id || `para-${sentCounter}`;
      return {
        id: paraId,
        end: p.end,
        speaker: p.speaker || null,
        questionId: p.questionId || null,
        heading: p.heading || null,
        teacherSummary: p.teacherSummary || null,
        downloadTrack: p.downloadTrack === 'reading' ? 'reading' : undefined,
        tocAnchorNode: anchorNode,
        start: typeof p.start === 'number' ? p.start : firstStart,
        sentences: (p.sentences || []).map((s: any) => ({
          id: s.id || `sent-${sentCounter++}`,
          start_time: s.start ?? s.start_time ?? 0,
          end_time: s.end ?? s.end_time ?? 0,
          speaker: s.speaker || p.speaker || null,
          text: s.text || '',
          rawText: s.rawText,
          figures: readerFigures(s.figures, cPath, baseUrl),
          awaiting: s.awaiting,
          reviewStatus: s.reviewStatus,
          playbackBlockedReason: s.playbackBlockedReason,
          treatiseQuote: s.treatiseQuote ?? false,
          verseAnnotations: verseAnnotations.value[s.id] || [],
          reviewNeeded: s.reviewNeeded ?? false,
          uncertainty: s.uncertainty ?? null,
          agentReviewStatus: s.agentReviewStatus ?? null,
          agentReviewConfidence: s.agentReviewConfidence ?? null,
        })),
        verbatimSentences: Array.isArray(p.verbatimSentences)
          ? p.verbatimSentences.map((vs: any) => ({
              id: vs.id || `v-${paraId}-${++verbatimCounter}`,
              start_time: vs.start ?? vs.start_time ?? 0,
              end_time: vs.end ?? vs.end_time ?? 0,
              speaker: vs.speaker || null,
              text: vs.text || '',
              treatiseQuote: vs.treatiseQuote ?? false,
              verseAnnotations: verseAnnotations.value[vs.id] || [],
              reviewNeeded: vs.reviewNeeded ?? false,
              uncertainty: vs.uncertainty ?? null,
              playbackBlockedReason: vs.playbackBlockedReason ?? null,
              agentReviewStatus: vs.agentReviewStatus ?? null,
              agentReviewConfidence: vs.agentReviewConfidence ?? null,
            }))
          : [],
      };
    });

    if (!isCurrentLoad()) return;
    // 段落落地（整頁高度由 0 變成完整內容）也會送出 window scroll；
    // 慢網路下 fetch 可能超過 loadSession 開頭那次 300ms 抑制窗口，故落地前再標一次，
    // 否則會被 onUserScroll 誤判成手動捲離、浮動「回到播放處」入口常駐。
    markProgrammaticScroll(600);
    paragraphs.value = parsedParagraphs;

    const allSentences = parsedParagraphs.flatMap((p: any) => p.sentences);
    playerStore.setSentences(allSentences);
    annotationStore.loadSessionAnnotations(sessionId);

    if (allSentences.length > 0) {
      const last = allSentences[allSentences.length - 1];
      mediaDuration.value = last.end ?? last.end_time ?? 0;
    }
    // 時長只有在真的拿到（session 句尾估算、音訊 metadata 或 YouTube onReady）時才結束 skeleton；
    // audio/mp3 且根本沒有音源（audioSourceMissing）時不會再有人回報時長，直接結束 pending 避免骨架卡住。
    if (mediaDuration.value > 0 || audioSourceMissing.value) {
      mediaDurationPending.value = false;
    }

    isMediaPlaying.value = false;
    stopYTTracker();
    const savedPosition = loadPlaybackPosition(targetCourseId, sessionId);
    if (savedPosition > 0) playerStore.updateTime(savedPosition);
    loadedPlaybackIdentity = { courseId: targetCourseId, sessionId };
    youtubeRestoreStart.value = activeMediaType.value === 'video/youtube' && savedPosition > 0
      ? savedPosition : null;
    youtubePendingStart.value = youtubeRestoreStart.value;
    updateMediaSessionMetadata();

    const audioEl = document.getElementById('audio-element') as HTMLAudioElement;
    if (audioEl) {
      audioEl.pause();
      if (activeMediaType.value === 'audio/mp3' && currentAudioUrl.value && currentAudioUrl.value.startsWith('http')) {
        audioEl.src = currentAudioUrl.value;
        audioEl.defaultPlaybackRate = playerStore.playbackRate;
        audioEl.load();
        audioEl.playbackRate = playerStore.playbackRate;
        restoreAudioPosition(audioEl, savedPosition);
      } else {
        audioEl.removeAttribute('src');
        audioEl.load();
      }
      // 換講／重設 src 後重新套用靜音狀態（P0-1 第二列靜音接手原生控制）。
      applyMuteState();
    }

    if (activeMediaType.value === 'video/youtube') {
      scheduleYouTubePlayerSetup();
    }
  } catch (err) {
    if (!isCurrentLoad()) return;
    mediaDurationPending.value = false;
    audioSourceMissing.value = false;
    paragraphs.value = [];
    playerStore.setSentences([]);
    currentAudioUrl.value = '';
    currentYoutubeVideoId.value = '';
    currentTranscriptOverview.value = null;
    sourceOutline.value = null;
    currentStudyScaffolding.value = null;
    currentDiscussionQuestions.value = [];
    currentReaderNotice.value = '';
    currentReaderRebuiltAt.value = '';
    currentVerbatimLabel.value = '';
    currentQualityReviewUrl.value = '';
    sessionLoadError.value = `第 ${sessionId} 堂載入失敗，未顯示其他講次內容。請檢查網路後重試。`;
    console.error(`載入講次 ${sessionId} 逐字稿失敗:`, err);
  } finally {
    if (isCurrentLoad()) isLoading.value = false;
  }
}

async function retryLoadSession() {
  sessionLoadError.value = null;
  if (!courseStore.sessions.length) await loadRealCourseData();
  if (currentSessionId.value) await loadSession(currentSessionId.value);
}

const adjudication = useAdjudication({
  courseId: () => courseStore.currentCourseId,
  sessionId: currentSessionId,
  sentences: () => playerStore.sentences,
  mediaType: () => activeMediaType.value,
  audioUrl: () => currentAudioUrl.value,
  youtube: () => ytPlayer,
  loadSession,
});

// AI 建議（裁決介面）：唯讀顯示層，裁決只存 localStorage 新 key，永不回寫正文。
const suggestionDecidedBy = ref('lee');
const suggestions = useSuggestions({
  courseId: () => courseStore.currentCourseId,
  sessionId: currentSessionId,
  sentences: () => playerStore.sentences as any[],
  decidedBy: () => suggestionDecidedBy.value,
  // 課程選擇器顯示時（無 course 參數）不得發出任何 fetch。
  enabled: () => suggestionFetchEnabled.value && !isCourseChooserOpen.value,
});
watch(isCourseChooserOpen, (open) => {
  if (!open) suggestionFetchEnabled.value = true;
});
const suggestionPanelOpen = ref(false);
let suggestionAuditionTimer: number | null = null;
function openSuggestionPanel(sentence?: any) {
  suggestionPanelOpen.value = true;
  if (sentence && suggestions.sentenceMap.value.get(sentence.id)?.length) {
    let rows = suggestions.filtered.value;
    let index = rows.findIndex((row) => row.sentenceId === sentence.id);
    if (index < 0) {
      // 目前篩選看不到該句時切回全部，游標仍定位到該句。
      suggestions.filter.value = 'all';
      rows = suggestions.filtered.value;
      index = rows.findIndex((row) => row.sentenceId === sentence.id);
    }
    if (index >= 0) suggestions.cursor.value = index;
  }
  nextTick(() => suggestionPanelRef.value?.focus());
}
const suggestionPanelRef = ref<InstanceType<typeof SuggestionPanel> | null>(null);
function seekToSuggestion(row: {start: number; sentenceId: string} | null) {
  if (!row) return;
  const sentence = playerStore.sentences.find((s) => s.id === row.sentenceId);
  const target = sentence ? (sentence.start_time ?? row.start) : row.start;
  if (Number.isFinite(target)) seekToTime(target);
  if (row.sentenceId) scrollToTargetProgrammatic(document.getElementById(row.sentenceId));
}
function moveSuggestion(delta: number) {
  const row = suggestions.move(delta);
  seekToSuggestion(row);
}
function auditionSuggestion(row: {start: number; sentenceId?: string}) {
  const sentence = row.sentenceId ? playerStore.sentences.find((s) => s.id === row.sentenceId) : null;
  const startTime = Number.isFinite(sentence?.start_time) ? (sentence!.start_time as number) : row.start;
  const audio = activeMediaType.value === 'audio/mp3' && currentAudioUrl.value
    ? document.getElementById('audio-element') as HTMLAudioElement : null;
  const youtube = activeMediaType.value === 'video/youtube' ? ytPlayer : null;
  const windowRange = auditionWindow(startTime);
  if (suggestionAuditionTimer !== null) globalThis.clearTimeout(suggestionAuditionTimer);
  const finish = () => {
    suggestionAuditionTimer = null;
    try { if (audio) audio.pause(); else youtube?.pauseVideo(); } catch {}
  };
  try {
    if (audio) {
      audio.currentTime = windowRange.start;
      void audio.play().catch(() => uiStore.showToast('音檔不可用，無法試聽', 'warning', 2500));
    } else if (youtube) {
      youtube.unMute?.();
      youtube.seekTo(windowRange.start, true);
      youtube.playVideo();
    } else {
      uiStore.showToast('音檔不可用或 YouTube 尚未就緒，無法試聽。', 'warning', 2500);
      return;
    }
  } catch {
    uiStore.showToast('音檔不可用，無法試聽', 'warning', 2500);
    return;
  }
  suggestionAuditionTimer = globalThis.setTimeout(finish, 3000);
}
function sentenceSuggestionRows(sentenceId: string) {
  return suggestions.sentenceMap.value.get(sentenceId) || [];
}
function acceptedSuggestionRows(sentenceId: string) {
  return sentenceSuggestionRows(sentenceId).filter((row) => suggestions.decisions.value[row.id]?.decision === 'accept');
}
function suggestionBadgeLabel(sentenceId: string) {
  const rows = sentenceSuggestionRows(sentenceId);
  if (!rows.length) return '';
  const decided = rows.filter((row) => suggestions.decisions.value[row.id]).length;
  const accepted = rows.filter((row) => suggestions.decisions.value[row.id]?.decision === 'accept').length;
  if (decided === 0) return `AI 建議 ${rows.length}`;
  if (accepted === rows.length) return `已接受 ${accepted}（未回寫）`;
  if (decided === rows.length) return `已拒絕 ${rows.length - accepted}`;
  return `AI 建議 ${rows.length}（已裁決 ${decided}）`;
}

function sentenceSegments(sentence: any) {
  const text = annotationStore.corrections[sentence.id]?.corrected || sentence.text || '';
  return splitVerseText(text, sentence.verseAnnotations || []).flatMap((segment: any) => {
    return segment.text.split(/(「[^」]*」|『[^』]*』)/g).filter(Boolean).map((part: string) => ({
      ...segment,
      text: part,
      isTreatiseQuote: Boolean(sentence.treatiseQuote || /^「[^」]*」$/.test(part) || /^『[^』]*』$/.test(part)),
    }));
  });
}

// 根據段落起始時間匹配科判節點 (對齊 V1 findTOCNodeAtParagraphStart：嚴格匹配 node.sessionId === sessionId)
function findTOCNodeAtParagraphStart(paraStart: number, sessionId: string, tolerance = 2) {
  if (currentTocTree.value.length === 0) return null;
  let match: any = null;
  function walk(nodes: any[]) {
    if (!Array.isArray(nodes)) return;
    for (const node of nodes) {
      const sessionMatch = node.sessionId === sessionId;
      const ts = node.timestamp ?? node.start_time ?? 0;
      if (sessionMatch && (ts > 0 || (ts === 0 && currentTocProjection.value !== null)) && Math.abs(ts - paraStart) <= tolerance) {
        match = { title: node.title, timestamp: ts, page: node.page, sessionId: node.sessionId };
      }
      if (node.children && node.children.length > 0) {
        walk(node.children);
      }
    }
  }
  walk(currentTocTree.value);
  return match;
}

function getSentenceTitle(s: any): string {
  const corr = annotationStore.corrections[s.id];
  if (corr) {
    return `【已校勘】原音：${corr.original}（雙擊可再次校對）`;
  }
  return '單擊跳播 ｜ 連擊兩下（Double Click）進入校對與筆記';
}

function toggleSidebar() {
  if (window.innerWidth <= 768) {
    if (uiStore.isMobileDrawerOpen) uiStore.closeAllDrawers();
    else uiStore.openMobileDrawer();
  } else {
    isSidebarCollapsed.value = !isSidebarCollapsed.value;
  }
}

function setTheme(theme: any) {
  uiStore.setTheme(theme);
  document.body.setAttribute('data-theme', theme);
  saveReaderPreferences({ theme });
}

function zoomFont(delta: number) {
  uiStore.setFontSizeRatio(uiStore.fontSizeRatio + delta);
  saveReaderPreferences({ fontSizeRatio: uiStore.fontSizeRatio });
}

// 純閱讀模式（P0-3）：進入／退出都先擷取段落錨點，版面變動後還原同一視口位置。
let pureReadingAnchorCancel: (() => void) | null = null;
async function togglePureReadingMode() {
  const anchor = captureReadingAnchor();
  uiStore.togglePureReadingMode();
  if (uiStore.pureReadingMode) uiStore.closeAllDrawers();
  await nextTick();
  // 版面在隱藏 chrome 後仍會逐幀微調（字體／圖片），短時間窗內持續校正錨點。
  // 先取消前一輪校正（避免 listener 堆疊），並保留 handle 供 unmount 清理。
  pureReadingAnchorCancel?.();
  // 還原捲動屬程式捲動：標記抑制窗口，避免被 onUserScroll 誤判成使用者手動捲離（自動跟隨被關掉）。
  markProgrammaticScroll(3200);
  // 同時凍結自動跟隨，否則播放中的「回到當前句」自動捲動會與 3 秒錨點校正互相拉扯。
  freezeAutoScroll(3200);
  pureReadingAnchorCancel = restoreReadingAnchorStably(anchor, undefined, undefined, 3000);
}

function toggleAutoFollow() {
  uiStore.toggleAutoFollow();
  saveReaderPreferences({ autoFollow: uiStore.autoFollow });
  if (uiStore.autoFollow) returnToPlaying();
  // 關閉自動跟隨時，殘留的「手動捲離」狀態必須清掉，否則浮動入口會永久滯留。
  else playerStore.resetScrollLock();
}

function selectSession(id: string) {
  loadSession(id);
  if (uiStore.isMobileDrawerOpen) uiStore.closeAllDrawers();
}

// 滾動防凍結機制 (對齊 V1 freezeAutoScroll: 點擊時凍結自動滾動，防止搶畫面與跳動)
let lastClickTime = 0;
let lastClickTarget = '';
let singleClickTimer: any = null;
let autoScrollFrozenUntil = 0;

function freezeAutoScroll(durationMs = 600) {
  autoScrollFrozenUntil = Math.max(autoScrollFrozenUntil, Date.now() + durationMs);
}

function isAutoScrollFrozen(): boolean {
  return !uiStore.autoFollow || Date.now() < autoScrollFrozenUntil;
}

// 程式捲動抑制窗口見 utils/programmaticScroll：自動跟隨／深連結／TOC 錨點等程式主動捲動會標記窗口，
// 一旦出現真實手勢（wheel／touchmove／鍵盤捲動鍵／pointerdown）窗口立即失效。
function scrollToTargetProgrammatic(el: Element | null | undefined, options: { forceInstant?: boolean } = {}) {
  if (!el) return;
  // instant 捲動 1–2 frame 即到位，只需短窗口；平滑捲動才需要長窗口。
  markProgrammaticScroll(options.forceInstant ? 250 : 2000);
  scrollToTarget(el, options);
}

// 單擊立即跳播 (保留瀏覽器 User Activation 用戶手勢，防止被 Autoplay 策略攔截) vs 雙擊編輯
let sentenceSelectionPointer: {id:number;x:number;y:number;moved:boolean}|null=null;
let sentenceDragUntil=0;
function startSentenceSelection(event:PointerEvent) {
  if(event.button!==0)return;
  sentenceDragUntil=0;
  sentenceSelectionPointer={id:event.pointerId,x:event.clientX,y:event.clientY,moved:false};
}
function moveSentenceSelection(event:PointerEvent) {
  const pointer=sentenceSelectionPointer;
  if(pointer && pointer.id===event.pointerId && Math.hypot(event.clientX-pointer.x,event.clientY-pointer.y)>5)pointer.moved=true;
}
function endSentenceSelection(event:PointerEvent) {
  if(!sentenceSelectionPointer || sentenceSelectionPointer.id!==event.pointerId)return;
  moveSentenceSelection(event);
  if(sentenceSelectionPointer.moved)sentenceDragUntil=performance.now()+650;
  sentenceSelectionPointer=null;
}
function cancelSentenceSelection() {sentenceSelectionPointer=null;}
onMounted(()=>{
  window.addEventListener('pointermove',moveSentenceSelection,{passive:true});
  window.addEventListener('pointerup',endSentenceSelection);
  window.addEventListener('pointercancel',cancelSentenceSelection);
});
onUnmounted(()=>{
  window.removeEventListener('pointermove',moveSentenceSelection);
  window.removeEventListener('pointerup',endSentenceSelection);
  window.removeEventListener('pointercancel',cancelSentenceSelection);
});
// 單擊捲動的守衛：元素已完整落在「可讀視窗」內就不捲，否則雙擊的第二次點擊
// 會落到捲動後的別句（雙擊進編輯失效）。可讀視窗下緣取固定播放列上緣。
function isElementFullyReadable(el: Element) {
  const rect = el.getBoundingClientRect();
  if (rect.height === 0) return false;
  // 上方固定／吸頂列（header、科判祖先鏈）會蓋住句子頂部，一樣不算完整可讀。
  let topLimit = 0;
  for (const selector of ['.app-header', '.sticky-doctrinal-bar']) {
    const bar = document.querySelector(selector);
    if (!bar) continue;
    const style = getComputedStyle(bar);
    if (style.position === 'fixed' || style.position === 'sticky') {
      topLimit = Math.max(topLimit, bar.getBoundingClientRect().bottom);
    }
  }
  if (rect.top < topLimit) return false;
  let bottomLimit = window.innerHeight;
  const player = document.querySelector('.fixed-player');
  if (player) {
    const playerStyle = getComputedStyle(player);
    if (playerStyle.position === 'fixed' || playerStyle.position === 'sticky') {
      bottomLimit = Math.min(bottomLimit, player.getBoundingClientRect().top);
    }
  }
  return rect.bottom <= bottomLimit;
}
function handleSentenceClick(s: any) {
  // Native double-click selects a word; suppress only selection from a pointer drag.
  if(performance.now()<sentenceDragUntil && window.getSelection()?.isCollapsed===false){
    lastClickTime=0;
    lastClickTarget='';
    return;
  }
  const now = Date.now();
  const clickTarget = `${currentSessionId.value}:${s.id}`;
  if (now - lastClickTime < 450 && lastClickTime > 0 && lastClickTarget === clickTarget) {
    // 450ms 內連續點擊同講次同一句：確認為雙擊，進入編輯彈窗，並凍結滾動 1500ms
    lastClickTime = 0;
    lastClickTarget = '';
    freezeAutoScroll(1500);
    openSentenceEditor(s);
    return;
  }
  lastClickTime = now;
  lastClickTarget = clickTarget;

  if (s.playbackBlockedReason) {
    uiStore.showToast(s.playbackBlockedReason, 'warning', 6000);
    return;
  }

  // 單擊：立即同步跳播，保留使用者主動點擊手勢權杖，聲音即點即播
  freezeAutoScroll(600);
  playerStore.resetScrollLock();
  playerStore.activeSentenceId = s.id;
  const clickedSentence = playerStore.sentences.find((sentence) => sentence.id === s.id) || s;
  const sentenceTime = Number(clickedSentence.start_time ?? clickedSentence.start ?? 0);
  // Keep sentence clicks playable even when the external YouTube API has not
  // initialized yet; this assignment is reactive and survives Vue re-renders.
  if (currentYoutubeVideoId.value && (!(window as any).YT || !ytPlayer)) {
    youtubeAutoplayStart.value = Math.max(0, Math.floor(sentenceTime));
  }
  seekToTime(sentenceTime);
  const el = document.getElementById(s.id);
  if (el && !isAutoScrollFrozen() && !isElementFullyReadable(el)) {
    scrollToTargetProgrammatic(el);
  }
}

function openSentenceEditor(s: any) {
  const allSentences = playerStore.sentences;
  const idx = allSentences.findIndex(x => x.id === s.id);
  if (idx >= 0) {
    const prevSent = idx > 0 ? allSentences[idx - 1] : null;
    const nextSent = idx < allSentences.length - 1 ? allSentences[idx + 1] : null;
    annotationStore.openEditor(s, { prev: prevSent, next: nextSent });
    return;
  }
  const allVerbatim = paragraphs.value.flatMap((p) => p.verbatimSentences || []);
  const vIdx = allVerbatim.findIndex((x: any) => x.id === s.id);
  const prevVerbatim = vIdx > 0 ? allVerbatim[vIdx - 1] : null;
  const nextVerbatim = vIdx >= 0 && vIdx < allVerbatim.length - 1 ? allVerbatim[vIdx + 1] : null;
  annotationStore.openEditor(s, { prev: prevVerbatim, next: nextVerbatim });
}

function onNativeTimeUpdate(e: any) {
  const audio = e.target as HTMLAudioElement;
  if (audio) {
    playerStore.updateTime(audio.currentTime);
    persistCurrentPlaybackPosition();
    updateMediaSessionPlayback();
  }
}

function onNativePlay() {
  hasMediaEnded.value = false;
  isAudioLoading.value = false;
  audioLoadFailed.value = false;
  isMediaPlaying.value = true;
  updateMediaSessionPlayback();
}

function onNativePause() {
  isMediaPlaying.value = false;
  persistCurrentPlaybackPosition(true);
  updateMediaSessionPlayback();
}

function onNativeAudioError() {
  proofreadAudioError.value=audioUnavailableMessage.value;
  isAudioLoading.value = false;
  isMediaPlaying.value = false;
  audioLoadFailed.value = true;
  mediaDurationPending.value = false;
  uiStore.showToast(audioUnavailableMessage.value, 'warning', 6000);
}

// 恢復跟隨（三態語意的第三態 transition）：手動捲離後單擊即回到當前播放句並重新跟隨。
function returnToPlaying() {
  playerStore.resetScrollLock();
  if (!uiStore.autoFollow) {
    uiStore.setAutoFollow(true);
    saveReaderPreferences({ autoFollow: true });
  }
  const el = playerStore.activeSentenceId ? document.getElementById(playerStore.activeSentenceId) : null;
  // 一次點擊要立刻到位，不走長距離平滑動畫。
  if (el) scrollToTargetProgrammatic(el, { forceInstant: true });
}

async function openCurrentTOCPosition() {
  markProgrammaticScroll();
  // 科判目錄收在摺疊區裡、內容只在展開時掛載：先展開並等 DOM 出現再請手風琴定位。
  openPrepDetails();
  await nextTick();
  void tocAccordionRef.value?.revealCurrentPosition?.();
}

// TOC 錨點跳轉：明確導覽到播放位置 → 恢復跟隨並捲到該句（即使處於手動捲離狀態也不能失效）。
function seekToTimeFromNavigation(timestamp: number) {
  // TOC 錨點是「明確的導覽動作」（使用者指定了要去的段落），因此一律捲到目標句並恢復跟隨；
  // 唯一例外是使用者主動關閉自動跟隨——那時只跳時間，不搶畫面。
  // 註：展開科判手風琴會造成版面 scroll anchoring（scrollY 位移、送出 window scroll），
  // 若此處要求「必須仍在跟隨中才捲」，點完錨點會什麼都不動，所以不能沿用 detached 判斷。
  const autoFollowDisabled = !uiStore.autoFollow;
  seekToTime(timestamp);
  if (autoFollowDisabled) return;
  playerStore.resetScrollLock();
  const id = playerStore.activeSentenceId;
  if (id) scrollToTargetProgrammatic(document.getElementById(id));
}

function formatTime(secs: number): string {
  const m = Math.floor(secs / 60);
  const s = Math.floor(secs % 60);
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

// 監聽播放倍率變更
watch(() => playerStore.playbackRate, (rate) => {
  saveReaderPreferences({ playbackRate: rate });
  updateMediaSessionPlayback();
  if (activeMediaType.value === 'video/youtube') {
    if (ytPlayer && typeof ytPlayer.setPlaybackRate === 'function') {
      try {
        ytPlayer.setPlaybackRate(rate);
      } catch (e) {}
    }
    const ytIframe = document.getElementById('youtube-iframe') as HTMLIFrameElement;
    if (ytIframe && ytIframe.contentWindow) {
      ytIframe.contentWindow.postMessage(
        JSON.stringify({ event: 'command', func: 'setPlaybackRate', args: [rate] }),
        '*'
      );
    }
  } else {
    const audio = document.getElementById('audio-element') as HTMLAudioElement;
    if (audio) {
      audio.defaultPlaybackRate = rate;
      audio.playbackRate = rate;
    }
  }
});

watch(() => uiStore.theme, (theme) => {
  if (typeof document !== 'undefined') document.body.setAttribute('data-theme', theme);
  saveReaderPreferences({ theme });
});

// 純閱讀模式：body 屬性為 CSS 唯一開關（tokens.css 主題真相不動）。
watch(() => uiStore.pureReadingMode, (enabled) => {
  applyPureReadingBodyFlag(Boolean(enabled));
}, { immediate: true });

// 純閱讀模式會暫停校核模式（ProofreadPanel 會把未儲存草稿 persistDraft 後才卸載，
// 不會丟失編輯）；退出純閱讀時還原原本的校核狀態。
const proofreadSuspendedByPureReading = ref(false);
watch(() => uiStore.pureReadingMode, (enabled) => {
  if (enabled) {
    if (proofreadMode.value) {
      proofreadMode.value = false;
      proofreadSuspendedByPureReading.value = true;
    }
  } else if (proofreadSuspendedByPureReading.value) {
    proofreadSuspendedByPureReading.value = false;
    proofreadMode.value = true;
  }
}, { immediate: true });

onUnmounted(() => {
  pureReadingAnchorCancel?.();
  pureReadingAnchorCancel = null;
  applyPureReadingBodyFlag(false);
});

watch(() => uiStore.fontSizeRatio, (fontSizeRatio) => {
  saveReaderPreferences({ fontSizeRatio });
});

watch(() => uiStore.autoFollow, (autoFollow) => {
  saveReaderPreferences({ autoFollow });
});

watch(() => [playerStore.currentTime, mediaDuration.value, isMediaPlaying.value], () => {
  persistCurrentPlaybackPosition();
  updateMediaSessionPlayback();
});

// 暴露 CLI / API 測試介面 (供純文字 CLI 驗收，零截圖 Token 消耗)
if (typeof window !== 'undefined') {
  (window as any).__TEST_API__ = {
    getState: () => ({
      sessionId: currentSessionId.value,
      currentTime: playerStore.currentTime,
      activeSentenceId: playerStore.activeSentenceId,
      activeSentenceIndex: playerStore.activeSentenceIndex,
      activeSentenceText: playerStore.sentences[playerStore.activeSentenceIndex]?.text || null,
      isUserScrolling: playerStore.isUserScrolling,
      sentenceCount: playerStore.sentences.length,
      tocChain: activeTOCChain.value.map((n: any) => n.title),
      playbackRate: playerStore.playbackRate,
    }),
    seek: (t: number) => seekToTime(t),
    tick: (t: number) => playerStore.updateTime(t),
    clickSentence: (id: string) => {
      const s = playerStore.sentences.find((x: any) => x.id === id);
      if (s) handleSentenceClick(s);
    },
    loadSession: (sid: string) => loadSession(sid),
    waitForInitialLoad: () => initialReaderLoad,
    isProgrammaticScrollWindow: () => isProgrammaticScrollWindow(),
  };
}
</script>

<style scoped>
.proofread-toggle { min-height:44px; min-width:44px; padding:.6rem 1rem; }
.app-root {
  display: flex;
  flex-direction: column;
  min-height: 100vh;
  background-color: var(--bg-color);
  color: var(--text-main);
  font-family: var(--font-serif);
  padding-bottom: calc(var(--player-height) + 26px);
  transition: var(--transition-smooth);
}

/* 頂部三段導航 */
.app-header {
  position: sticky;
  top: 0;
  z-index: 50;
  height: var(--header-height);
  background-color: var(--card-bg);
  border-bottom: 1px solid var(--border-color);
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 16px;
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.04);
  gap: 12px;
}

.header-left {
  display: flex;
  align-items: center;
  gap: 10px;
}

.icon-btn {
  background: none;
  border: 1px solid var(--border-color);
  border-radius: var(--radius-sm);
  padding: 6px 10px;
  cursor: pointer;
  color: var(--text-main);
}

.brand-title {
  font-size: 1.05rem;
  margin: 0;
  font-weight: 700;
  letter-spacing: 0.5px;
}

.course-badge {
  font-size: 0.75rem;
  background-color: var(--sidebar-bg);
  padding: 2px 6px;
  border-radius: var(--radius-sm);
  color: var(--primary-color);
}

.header-btn {
  padding: 6px 10px;
  font-size: 0.82rem;
  background: rgba(0, 0, 0, 0.03);
  border: 1px solid var(--border-color);
  border-radius: var(--radius-sm);
  cursor: pointer;
  color: var(--text-main);
  text-decoration: none;
  display: flex;
  align-items: center;
  gap: 3px;
  white-space: nowrap;
  transition: background 0.15s ease;
}

.header-btn:hover {
  background: rgba(154, 52, 18, 0.08);
}
.cross-search-open-btn {
  padding: 6px 10px;
  min-height: 36px;
  font-size: 0.82rem;
  background: rgba(0, 0, 0, 0.03);
  border: 1px solid var(--border-color);
  border-radius: var(--radius-sm);
  cursor: pointer;
  color: inherit;
  white-space: nowrap;
}
.chooser-cross-search {
  display: flex;
  justify-content: center;
  margin: 10px 0 4px;
}
.chooser-cross-search .cross-search-open-btn {
  min-height: 44px;
  padding: 8px 22px;
  font-size: 0.95rem;
}

.header-center {
  min-width: 0;
  flex: 1;
  display: flex;
  align-items: center;
  gap: 8px;
  max-width: 440px;
}

.search-box {
  display: flex;
  align-items: center;
  background-color: var(--sidebar-bg);
  border: 1px solid var(--border-color);
  border-radius: var(--radius-md);
  padding: 4px 10px;
  gap: 8px;
}

.search-icon {
  font-size: 0.85rem;
  color: var(--text-muted);
}

.search-box input::placeholder {
  color: var(--placeholder-color);
  opacity: 1;
}
.search-box input {
  min-width: 0;
  width: 100%;
  flex: 1;
  border: none;
  background: transparent;
  outline: none;
  color: var(--text-main);
  font-size: 0.9rem;
}

.search-nav-tools {
  display: flex;
  align-items: center;
  gap: 4px;
}

.results-count {
  font-size: 0.75rem;
  color: var(--text-muted);
  font-family: monospace;
}

.search-arrow-btn {
  background: none;
  border: none;
  cursor: pointer;
  font-size: 0.7rem;
  color: var(--text-main);
  padding: 2px 4px;
  border-radius: 2px;
}

.search-arrow-btn:hover {
  background: rgba(0, 0, 0, 0.1);
}

.header-right {
  display: flex;
  align-items: center;
  gap: 8px;
}

.theme-selector {
  display: flex;
  background-color: var(--sidebar-bg);
  border-radius: var(--radius-sm);
  padding: 2px;
  border: 1px solid var(--border-color);
}

.theme-btn {
  background: none;
  border: none;
  padding: 4px 6px;
  font-size: 0.85rem;
  cursor: pointer;
  border-radius: var(--radius-sm);
  opacity: 0.6;
}

.theme-btn.active {
  background-color: var(--card-bg);
  opacity: 1;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.05);
}

.font-controls {
  display: flex;
  align-items: center;
  gap: 4px;
  border: 1px solid var(--border-color);
  border-radius: var(--radius-sm);
  padding: 2px 6px;
}

.small-btn {
  background: none;
  border: none;
  cursor: pointer;
  font-size: 0.8rem;
  color: var(--text-main);
}

.font-ratio {
  font-size: 0.75rem;
  color: var(--text-muted);
  width: 34px;
  text-align: center;
}


/* 主體版面 */
.app-layout {
  display: flex;
  flex: 1;
  position: relative;
  align-items: flex-start;
}

/* 側邊欄 */
.sidebar {
  width: var(--sidebar-width, 280px);
  background-color: var(--sidebar-bg);
  border-right: 1px solid var(--border-color);
  display: flex;
  flex-direction: column;
  transition: transform var(--transition-smooth);
  position: sticky;
  top: var(--reader-header-height, var(--header-height));
  height: calc(100vh - var(--reader-header-height, var(--header-height)) - var(--player-height));
  max-height: calc(100vh - var(--reader-header-height, var(--header-height)) - var(--player-height));
  overflow: hidden;
  flex-shrink: 0;
}

.sidebar.collapsed {
  display: none;
}

.sidebar-header {
  padding: 12px;
  border-bottom: 1px solid var(--border-color);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.course-dropdown::placeholder,
.filter-input::placeholder {
  color: var(--placeholder-color);
  opacity: 1;
}
.course-dropdown, .filter-input {
  width: 100%;
  box-sizing: border-box;
  padding: 6px 10px;
  border: 1px solid var(--border-color);
  border-radius: var(--radius-sm);
  background-color: var(--card-bg);
  color: var(--text-main);
  font-size: 0.85rem;
}

.session-list {
  list-style: none;
  margin: 0;
  padding: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  flex: 1;
}

.session-item {
  padding: 10px 14px;
  border-bottom: 1px solid rgba(0, 0, 0, 0.04);
  cursor: pointer;
  display: flex;
  flex-direction: column;
  gap: 4px;
  transition: background var(--transition-fast);
}

.session-item:hover {
  background-color: rgba(154, 52, 18, 0.05);
}

.session-item.active {
  background-color: rgba(154, 52, 18, 0.12);
  border-left: 4px solid var(--accent-color);
}

.session-main {
  display: flex;
  align-items: center;
  gap: 8px;
}

.session-id {
  font-weight: 700;
  font-size: 0.85rem;
  color: var(--accent-color);
}

.session-title {
  font-size: 0.9rem;
  white-space: normal;
  overflow-wrap: anywhere;
}

.page-tag {
  font-size: 0.7rem;
  color: var(--text-muted);
  background-color: var(--card-bg);
  padding: 1px 4px;
  border-radius: 3px;
}

.sidebar-resizer {
  position: absolute;
  top: 0;
  right: -3px;
  width: 6px;
  bottom: 0;
  cursor: col-resize;
  z-index: 10;
}
.sidebar-resizer:hover {
  background: var(--accent-color);
}

/* 閱讀主區 */
.main-reader {
  flex: 1;
  max-width: var(--max-reader-width);
  margin: 0 auto;
  padding: 16px 32px 64px;
  width: 100%;
  box-sizing: border-box;
}

.session-loading {
  margin: 16px 0;
  color: var(--text-muted);
  font-size: 0.95rem;
}

.reader-breadcrumb {
  font-size: 0.85rem;
  color: var(--text-muted);
  margin-bottom: 8px;
  display: flex;
  align-items: center;
  gap: 6px;
}

/* 導讀／原始提綱／討論問題：一列摺疊，正文優先（試驗場 F1） */
.reader-prep {
  margin-bottom: 10px;
}
.reader-prep-summary {
  display: flex;
  align-items: center;
  min-height: 40px;
  padding: 6px 12px;
  border: 1px solid var(--border-color);
  border-radius: var(--radius-md);
  background: var(--card-bg);
  color: var(--text-muted);
  font-size: 0.9rem;
  font-weight: 500;
  cursor: pointer;
  list-style: none;
}
.reader-prep-summary::-webkit-details-marker {
  display: none;
}
.reader-prep-summary::before {
  content: '▸';
  margin-right: 8px;
  color: var(--accent-color);
}
.reader-prep[open] > .reader-prep-summary::before {
  content: '▾';
}
.reader-prep-body {
  padding-top: 16px;
}
.reader-prep:not([open]) > .reader-prep-body {
  display: none;
}
.crumb-home {
  cursor: pointer;
}
.crumb-home:hover {
  color: var(--accent-color);
}
.crumb-current {
  color: var(--text-main);
  font-weight: 500;
}

.toc-preview-badge {
  flex: 0 0 auto;
  font-size: 11px;
  line-height: 1.4;
  padding: 1px 6px;
  border-radius: 999px;
  border: 1px solid currentColor;
  opacity: 0.85;
}
.sticky-doctrinal-bar {
  position: sticky;
  top: var(--reader-header-height, var(--header-height));
  z-index: 40;
  background-color: var(--bg-color);
  padding: 8px 12px;
  border-bottom: 1px dashed var(--border-color);
  font-size: 0.85rem;
  color: var(--primary-color);
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  margin-bottom: 10px;
}

.chain-crumb {
  flex-shrink: 0;
  max-width: 100%;
  overflow-wrap: anywhere;
}

.session-article-header {
  margin-bottom: 16px;
  padding-bottom: 10px;
  border-bottom: 1px solid var(--border-color);
}

.session-article-title {
  font-size: 1.55rem;
  font-weight: 700;
  color: var(--primary-color);
  margin: 0 0 8px 0;
  line-height: 1.35;
}

.session-article-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
}

.agent-review-summary {
  margin-top: 8px;
  padding: 8px 12px;
  border-left: 3px solid #0f766e;
  border-radius: 6px;
  background: rgba(15, 118, 110, 0.08);
  color: var(--text-muted);
  font-size: 0.88rem;
}
.agent-review-summary strong {
  color: #b45309;
}

.meta-tag {
  font-size: 0.82rem;
  padding: 3px 10px;
  border-radius: 6px;
  background: var(--surface-bg);
  border: 1px solid var(--border-color);
  color: var(--text-muted);
}

.update-tag {
  background: rgba(154, 52, 18, 0.08);
  color: var(--accent-color);
  font-weight: 600;
  border-color: rgba(154, 52, 18, 0.2);
}

.status-tag {
  color: #166534;
  background: rgba(34, 197, 94, 0.1);
  border-color: rgba(34, 197, 94, 0.3);
  font-weight: 500;
}

.status-review-ready,
.status-candidate,
.status-candidate-review-required {
  color: #92400e;
  background: rgba(245, 158, 11, 0.12);
  border-color: rgba(245, 158, 11, 0.35);
}

.status-not-transcribed {
  color: #1e40af;
  background: rgba(59, 130, 246, 0.1);
  border-color: rgba(59, 130, 246, 0.3);
}

.status-unmarked {
  color: var(--text-muted);
  background: var(--surface-bg);
  border-color: var(--border-color);
}

.audio-access-notice {
  color: var(--text-muted);
  font-size: 0.85rem;
}

.transcript-pending-notice {
  margin: 12px 0 0;
  color: var(--text-muted);
  font-size: 0.9rem;
}

.transcript-empty-state {
  margin: 48px auto;
  max-width: 620px;
  padding: 40px 28px;
  text-align: center;
  background: var(--surface-bg);
  border: 1px solid var(--border-color);
  border-radius: 12px;
}

.transcript-empty-title {
  margin: 0 0 12px;
  font-size: 1.35rem;
  color: var(--text-primary);
}

.transcript-empty-message {
  margin: 0;
  color: var(--text-muted);
  font-size: 0.95rem;
  line-height: 1.7;
}

.audio-loading-status {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--text-muted);
  font-size: 0.82rem;
  white-space: nowrap;
}

.audio-loading-status::before {
  content: '';
  width: 0.8em;
  height: 0.8em;
  border: 2px solid currentColor;
  border-right-color: transparent;
  border-radius: 50%;
  animation: audio-loading-spin 0.8s linear infinite;
}

@keyframes audio-loading-spin {
  to { transform: rotate(360deg); }
}

.youtube-player-container {
  position: relative;
  width: 100%;
  padding-bottom: 56.25%; /* 16:9 Aspect Ratio */
  height: 0;
  margin-top: 16px;
  border-radius: 8px;
  overflow: hidden;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.08);
  background: #000;
}

.floating-video-toggle {
  position: absolute;
  top: 8px;
  right: 8px;
  z-index: 2;
  padding: 8px 12px;
  border: 1px solid #777;
  border-radius: 6px;
  background: #222;
  color: #fff;
  cursor: pointer;
}

.youtube-player-container.is-floating {
  position: fixed;
  top: calc(var(--header-height, 64px) + 12px);
  right: 16px;
  z-index: 90;
  width: min(400px, calc(100vw - 32px));
  height: auto;
  aspect-ratio: 16 / 9;
  padding-bottom: 0;
  margin-top: 0;
  box-shadow: 0 8px 32px rgba(0, 0, 0, 0.35);
}

/* 靠邊縮小（mini）：右下角固定小窗，避開底部播放列 */
.youtube-player-container.is-mini {
  position: fixed;
  right: 10px;
  bottom: 120px;
  top: auto;
  z-index: 92;
  width: 132px;
  height: auto;
  aspect-ratio: 16 / 9;
  padding-bottom: 0;
  margin-top: 0;
  border-radius: 10px;
  border: 1px solid rgba(255, 255, 255, 0.2);
  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.35);
}

/* mini 時 FAB 上移避開小窗 */
.video-mini-active .floating-fab {
  bottom: calc(var(--player-height, 80px) + 120px);
}
.video-mini-active .floating-fab-toc {
  bottom: calc(var(--player-height, 80px) + 166px);
}

.youtube-iframe {
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
  border: 0;
}

.page-tag {
  color: var(--text-muted);
}

.paragraph-block {
  margin-bottom: var(--paragraph-margin);
  line-height: var(--line-height);
  font-size: calc(1rem * var(--font-scale, 1));
}

.transcript-heading {
  font-size: 1.15rem;
  color: var(--accent-color);
  margin: 14px 0 8px;
  font-weight: 700;
}

.source-outline {
  margin: 16px 0 24px;
  padding: 12px 16px;
  border-left: 3px solid var(--accent-color);
  background: var(--box-bg);
}

.source-outline-heading {
  margin: 0 0 8px;
  color: var(--primary-color);
  font-size: 1rem;
}

.source-outline-list {
  margin: 0;
  padding-left: 1.4rem;
  line-height: 1.6;
}

.source-outline-note {
  display: block;
  margin-top: 8px;
  color: var(--text-muted);
  font-size: 0.8rem;
}

.source-outline-questions-heading {
  margin: 14px 0 8px;
  color: var(--primary-color);
  font-size: 0.95rem;
}

.source-outline-questions {
  max-height: 18rem;
  overflow-y: auto;
  margin: 0;
  padding-left: 1.4rem;
  line-height: 1.55;
  font-size: 0.88rem;
}

.source-outline-details {
  margin-top: 12px;
}

.source-outline-summary {
  cursor: pointer;
  color: var(--primary-color);
  font-size: 0.88rem;
  font-weight: 600;
  user-select: none;
}

.toc-anchor-card {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 4px 12px 4px 8px;
  margin: 6px 0 4px 0;
  background: linear-gradient(90deg, rgba(139, 30, 30, 0.07) 0%, rgba(197, 155, 39, 0.05) 100%);
  border: 1px solid rgba(139, 30, 30, 0.2);
  border-left: 3px solid var(--accent-color);
  border-radius: 0 20px 20px 0;
  font-size: 0.78rem;
  line-height: 1.3;
  cursor: default;
}

.toc-anchor-icon { font-size: 0.85rem; flex-shrink: 0; }
.toc-anchor-title { color: var(--primary-color); font-weight: 600; letter-spacing: 0.01em; }
.toc-anchor-page {
  background: var(--box-bg);
  color: var(--primary-color);
  border: 1px solid var(--box-border);
  border-radius: 4px;
  padding: 0 5px;
  font-size: 0.72rem;
  font-weight: 600;
  font-family: monospace;
}
.toc-anchor-ts {
  background: var(--box-bg);
  color: var(--accent-color);
  border-radius: 4px;
  padding: 0 5px;
  font-size: 0.72rem;
  font-weight: 600;
  font-family: monospace;
}

.paragraph-ts-badge {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 0.78rem;
  font-weight: 600;
  color: var(--accent-color, #8b1e1e);
  background: rgba(139, 30, 30, 0.08);
  border: 1px solid rgba(139, 30, 30, 0.22);
  border-radius: 4px;
  padding: 1px 6px;
  margin-right: 6px;
  cursor: pointer;
  user-select: none;
  vertical-align: 0.08em;
  line-height: 1.25;
  transition: all 0.15s ease;
}

.paragraph-ts-badge:hover {
  background: var(--accent-color, #8b1e1e);
  color: #fff;
  border-color: var(--accent-color, #8b1e1e);
  transform: translateY(-1px);
}

.session-header-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-top: 8px;
}

.verbatim-global-toggle-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 0.82rem;
  font-weight: 600;
  color: var(--primary-color);
  background: var(--box-bg);
  border: 1px solid var(--box-border);
  border-radius: 6px;
  padding: 5px 12px;
  cursor: pointer;
  transition: all 0.15s ease;
}

.verbatim-global-toggle-btn:hover,
.verbatim-global-toggle-btn.active {
  background: #1d4ed8;
  color: #ffffff;
  border-color: #1d4ed8;
}

.paragraph-verbatim-badge {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  font-size: 0.76rem;
  font-weight: 600;
  color: var(--primary-color);
  background: var(--box-bg);
  border: 1px solid var(--box-border);
  border-radius: 4px;
  padding: 1px 7px;
  margin-right: 6px;
  cursor: pointer;
  user-select: none;
  vertical-align: 0.08em;
  line-height: 1.25;
  transition: all 0.15s ease;
}

.paragraph-verbatim-badge:hover,
.paragraph-verbatim-badge.open {
  background: #4338ca;
  color: #ffffff;
  border-color: #4338ca;
}

.verbatim-drawer {
  margin: 10px 0 14px;
  padding: 12px 16px;
  background: rgba(248, 250, 252, 0.92);
  border: 1px solid rgba(148, 163, 184, 0.35);
  border-left: 4px solid #4338ca;
  border-radius: 0 8px 8px 0;
  font-size: 0.94em;
  line-height: 1.7;
}

[data-theme='dark'] .verbatim-drawer,
[data-theme='obsidian'] .verbatim-drawer {
  background: rgba(30, 41, 59, 0.65);
  border-color: rgba(100, 116, 139, 0.4);
  border-left-color: #818cf8;
}

.verbatim-drawer-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 8px;
  padding-bottom: 6px;
  border-bottom: 1px dashed rgba(148, 163, 184, 0.35);
}

.verbatim-drawer-title {
  font-size: 0.8rem;
  font-weight: 700;
  color: #4338ca;
}

[data-theme='dark'] .verbatim-drawer-title,
[data-theme='obsidian'] .verbatim-drawer-title {
  color: #a5b4fc;
}

.verbatim-drawer-close {
  background: none;
  border: none;
  font-size: 0.76rem;
  font-weight: 600;
  color: var(--text-muted);
  cursor: pointer;
  padding: 2px 6px;
  border-radius: 4px;
}

.verbatim-drawer-close:hover {
  background: rgba(0, 0, 0, 0.06);
  color: var(--text-main);
}

.verbatim-sentence-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.verbatim-sentence-item {
  display: block;
  padding: 4px 8px;
  border-radius: 5px;
  cursor: pointer;
  transition: background 0.15s ease;
}

.verbatim-sentence-item:hover {
  background: rgba(79, 70, 229, 0.06);
}

.verbatim-ts {
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 0.76rem;
  color: var(--text-muted);
  margin-right: 6px;
}

.verbatim-speaker-badge {
  display: inline-block;
  font-size: 0.76rem;
  font-weight: 700;
  border-radius: 4px;
  padding: 0 4px;
  margin-right: 4px;
}

.verbatim-speaker-badge.speaker-geshe {
  color: #9a3412;
  background: rgba(154, 52, 18, 0.1);
}

.verbatim-speaker-badge.speaker-student {
  color: #0369a1;
  background: rgba(3, 105, 161, 0.1);
}

.sentence {
  cursor: pointer;
  padding: 2px 2px;
  border-radius: 3px;
  transition: background var(--transition-fast);
  display: inline;
}

.sentence:hover {
  background-color: rgba(154, 52, 18, 0.08);
}

.verse-quote {
  color: #b91c1c;
  font-weight: 600;
}

.treatise-quote {
  color: #7c2d5a;
  background: rgba(124, 45, 90, 0.09);
  border-bottom: 2px solid rgba(124, 45, 90, 0.45);
  font-weight: 650;
}

.teacher-summary {
  margin: 14px 0 4px;
  padding: 12px 16px;
  border-left: 4px solid #b7791f;
  background: rgba(183, 121, 31, 0.09);
  border-radius: 0 6px 6px 0;
}

.teacher-summary-heading {
  margin: 0 0 6px;
  color: #8a5a12;
  font-size: 1rem;
  font-weight: 750;
}

.teacher-summary-list {
  margin: 0;
  padding-left: 1.25rem;
}

.sentence.active {
  background-color: var(--highlight-bg);
  border-bottom: 2px solid var(--highlight-border);
  color: var(--text-main);
  /* 不改字重：inline 加粗會讓長句重新折行，單擊瞬間整段文字下移（雙擊第二下就打到別的元素） */
  border-radius: 4px;
  box-shadow: 0 2px 8px rgba(180, 83, 9, 0.18);
  transition: background-color 0.25s cubic-bezier(0.16, 1, 0.3, 1), box-shadow 0.25s ease;
}

.sentence.has-correction {
  border-bottom: 2px solid #f59e0b;
  background-color: rgba(245, 158, 11, 0.08);
  border-radius: 3px;
}

.sentence.has-review-needed {
  border-bottom: 2px dashed #ea580c;
  background-color: rgba(234, 88, 12, 0.09);
  border-radius: 3px;
}

.sentence-review-badge {
  display: inline-flex;
  align-items: center;
  font-size: 0.72rem;
  font-weight: 600;
  color: #c2410c;
  background: #ffedd5;
  border: 1px solid #fdba74;
  padding: 1px 6px;
  border-radius: 4px;
  margin-left: 4px;
  cursor: pointer;
  vertical-align: middle;
  transition: all 0.15s ease;
}

.sentence-review-badge:hover {
  background: #fed7aa;
  transform: translateY(-1px);
}

.sentence.has-note {
  position: relative;
}

.sentence-note-badge {
  display: inline-flex;
  align-items: center;
  font-size: 0.72rem;
  font-weight: 600;
  color: #d97706;
  background: #fef3c7;
  border: 1px solid #fcd34d;
  padding: 1px 5px;
  border-radius: 4px;
  margin-left: 4px;
  cursor: pointer;
  vertical-align: middle;
  transition: all 0.15s ease;
}

.sentence-note-badge:hover {
  background: #fde68a;
  transform: translateY(-1px);
}

.sentence-suggestion-badge {
  display: inline-flex;
  align-items: center;
  font-size: 0.72rem;
  font-weight: 600;
  color: #1d4ed8;
  background: #dbeafe;
  border: 1px solid #93c5fd;
  padding: 1px 5px;
  border-radius: 4px;
  margin-left: 4px;
  min-height: 24px;
  cursor: pointer;
  vertical-align: middle;
}

.sentence-suggestion-badge.is-decided {
  color: #4b5563;
  background: #f3f4f6;
  border-color: #d1d5db;
}

.sentence-suggestion-accepted {
  display: inline-flex;
  flex-wrap: wrap;
  gap: 2px 6px;
  margin-left: 4px;
  vertical-align: middle;
  font-size: 0.86em;
}

.sentence-suggestion-accepted del {
  color: #6b7280;
  text-decoration: line-through;
}

.sentence-suggestion-accepted ins {
  text-decoration: none;
  color: #166534;
  background: #dcfce7;
  padding: 0 3px;
  border-radius: 3px;
}

.sentence.search-matched {
  background-color: rgba(254, 240, 138, 0.4);
}

.sentence.search-focused {
  background-color: rgba(250, 204, 21, 0.8);
  box-shadow: 0 0 0 2px #d97706;
}

.sentence-citation-btn { margin-left: 0.35rem; padding: 0 0.28rem; border: 1px solid var(--border-color); border-radius: 4px; color: var(--text-muted); background: transparent; font-size: 0.72rem; cursor: pointer; opacity: 0.55; }
.sentence-citation-btn:hover, .sentence-citation-btn:focus-visible { opacity: 1; color: var(--primary-color); }
.audio-unavailable-banner { margin: 0.75rem 0; padding: 0.65rem 0.8rem; border: 1px solid #f2c078; border-radius: 8px; color: #7c4a03; background: #fff7e6; }

/* 手動滾動狀態條 (對齊 V1) */
.scroll-lock-indicator {
  position: fixed;
  bottom: calc(var(--player-height) + 16px);
  left: 50%;
  transform: translateX(-50%);
  background-color: var(--primary-color);
  color: white;
  padding: 8px 16px;
  border-radius: 20px;
  font-size: 0.82rem;
  font-weight: 500;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.18);
  z-index: 90;
  animation: fadeIn 0.2s ease;
}

@keyframes fadeIn {
  from { opacity: 0; transform: translate(-50%, 8px); }
  to { opacity: 1; transform: translate(-50%, 0); }
}

/* 浮動 FAB */
.floating-fab {
  position: fixed;
  bottom: calc(var(--player-height) + 16px);
  right: 24px;
  background-color: var(--accent-color);
  color: white;
  border: none;
  border-radius: 999px;
  padding: 8px 16px;
  font-size: 0.85rem;
  font-weight: 600;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.15);
  cursor: pointer;
  z-index: 80;
  transition: transform var(--transition-fast);
}


.floating-fab:hover {
  transform: scale(1.05);
}

.floating-fab-toc {
  bottom: calc(var(--player-height) + 62px);
}

/* 置底固定播放器 */
.fixed-player {
  position: fixed;
  bottom: 0;
  left: 0;
  right: 0;
  height: var(--player-height);
  background-color: var(--card-bg);
  border-top: 1px solid var(--border-color);
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 24px;
  box-shadow: 0 -2px 10px rgba(0, 0, 0, 0.05);
  z-index: 100;
}

.player-info {
  display: flex;
  align-items: center;
  gap: 12px;
}

.now-session {
  font-weight: 700;
  color: var(--accent-color);
}

.time-readout {
  font-size: 0.85rem;
  color: var(--text-muted);
  font-family: monospace;
}

/* 載入中骨架（P1-4）：不顯示上一講的時間與時長 */
.skeleton {
  display: inline-block;
  border-radius: var(--radius-sm, 4px);
  background: linear-gradient(90deg, var(--surface-bg) 25%, var(--border-color) 50%, var(--surface-bg) 75%);
  background-size: 200% 100%;
  animation: skeleton-shimmer 1.2s ease-in-out infinite;
}
.skeleton-session { width: 72px; height: 1em; }
.skeleton-time { width: 48px; height: 0.85em; }
@keyframes skeleton-shimmer {
  from { background-position: 200% 0; }
  to { background-position: -200% 0; }
}
@media (prefers-reduced-motion: reduce) {
  .skeleton { animation: none; }
}

.player-controls {
  display: flex;
  align-items: center;
  gap: 12px;
}

.nav-session-btn {
  background: none;
  border: 1px solid var(--border-color);
  border-radius: var(--radius-sm);
  padding: 6px 10px;
  cursor: pointer;
  font-size: 0.9rem;
}
.nav-session-btn:disabled {
  opacity: 0.35;
  cursor: not-allowed;
}

.native-audio {
  height: 36px;
}

.custom-media-controls {
  display: flex;
  align-items: center;
  gap: 12px;
}

.custom-play-btn {
  background: var(--accent-color);
  color: #fff;
  border: none;
  border-radius: 50%;
  width: 36px;
  height: 36px;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  font-size: 1rem;
  transition: transform 0.15s ease, background-color 0.15s ease;
  box-shadow: 0 2px 5px rgba(0, 0, 0, 0.15);
}

.custom-play-btn:hover {
  transform: scale(1.08);
}

.custom-seek-step-btn {
  background: var(--surface-bg, rgba(0, 0, 0, 0.04));
  color: var(--text-main, #374151);
  border: 1px solid var(--border-color, #d1d5db);
  border-radius: 6px;
  padding: 3px 7px;
  font-size: 0.78rem;
  font-weight: 600;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: all 0.15s ease;
  line-height: 1;
}

.custom-seek-step-btn:hover {
  background: var(--primary-color, #1f2937);
  color: #fff;
  border-color: var(--primary-color, #1f2937);
  transform: translateY(-1px);
}

.custom-time-readout {
  font-size: 0.85rem;
  font-family: monospace;
  color: var(--text-muted);
  white-space: nowrap;
}

.custom-seek-slider {
  width: 180px;
  cursor: pointer;
  accent-color: var(--accent-color);
  height: 6px;
  border-radius: 3px;
}

@media (max-width: 768px) {
  .custom-seek-slider {
    width: 80px;
  }
  .custom-time-readout {
    font-size: 0.75rem;
  }
}

.rate-btn, .toc-trigger-btn {
  background: none;
  border: 1px solid var(--border-color);
  border-radius: var(--radius-sm);
  padding: 6px 10px;
  cursor: pointer;
  font-size: 0.85rem;
  font-weight: 600;
  color: var(--text-main);
}

/* 響應式佈局適配 */
    @media (max-width: 768px) {
      .app-header {
        padding: 0 10px;
      }
      .header-btn {
        display: none;
      }
      .theme-selector,
      .font-controls {
        display: none;
      }
  .search-box {
    max-width: 140px;
  }
  .sidebar {
    position: fixed;
    top: var(--reader-header-height, var(--header-height));
    bottom: var(--player-height);
    left: 0;
    height: auto;
    max-height: none;
    z-index: 90;
    transform: translateX(-100%);
    width: 80% !important;
    max-width: 320px;
    box-shadow: 4px 0 16px rgba(0, 0, 0, 0.1);
  }
  .sidebar.mobile-open {
    transform: translateX(0);
    z-index: 140;
  }
  .sidebar-backdrop {
    position: fixed;
    inset: 0;
    background-color: rgba(0, 0, 0, 0.4);
    z-index: 135;
  }
  .main-reader {
    padding: 16px 16px 48px;
  }
      .native-audio {
        width: 160px;
      }
      .fixed-player {
        padding: 0 8px;
      }
      .player-info {
        display: none;
      }
      .player-controls {
        width: 100%;
        min-width: 0;
        justify-content: center;
        gap: 6px;
      }
      .custom-media-controls {
        min-width: 0;
        gap: 6px;
      }
      .custom-time-readout {
        display: none;
      }
    }

/* 全域 Toast Banner 樣式 */
.global-toast-banner {
  position: fixed;
  top: calc(var(--reader-header-height, var(--header-height, 56px)) + 8px);
  right: 20px;
  z-index: 9999;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 12px 18px;
  border-radius: 10px;
  box-shadow: 0 10px 28px rgba(0, 0, 0, 0.18);
  font-size: 0.92rem;
  max-width: 460px;
  backdrop-filter: blur(8px);
  transition: all 0.3s cubic-bezier(0.16, 1, 0.3, 1);
}

.toast-icon {
  font-size: 1.15rem;
  flex-shrink: 0;
}

.toast-message {
  flex: 1;
  line-height: 1.4;
  font-weight: 500;
}

.toast-close {
  background: none;
  border: none;
  font-size: 1rem;
  cursor: pointer;
  opacity: 0.7;
  padding: 0 4px;
}
.toast-close:hover {
  opacity: 1;
}

.toast-success {
  background: rgba(240, 253, 244, 0.95);
  border: 1px solid rgba(34, 197, 94, 0.4);
  color: #15803d;
}

.toast-info {
  background: rgba(240, 249, 255, 0.95);
  border: 1px solid rgba(56, 189, 248, 0.4);
  color: #0369a1;
}

.toast-warning {
  background: rgba(254, 252, 232, 0.95);
  border: 1px solid rgba(234, 179, 8, 0.4);
  color: #a16207;
}

.toast-error {
  background: rgba(254, 242, 242, 0.95);
  border: 1px solid rgba(239, 68, 68, 0.4);
  color: #b91c1c;
}

/* 深色模式適配 */
[data-theme='dark'] .toast-success,
[data-theme='obsidian'] .toast-success {
  background: rgba(22, 101, 52, 0.92);
  border-color: rgba(34, 197, 94, 0.5);
  color: #dcfce7;
}

[data-theme='dark'] .toast-info,
[data-theme='obsidian'] .toast-info {
  background: rgba(7, 89, 133, 0.92);
  border-color: rgba(56, 189, 248, 0.5);
  color: #e0f2fe;
}

.toast-fade-enter-active,
.toast-fade-leave-active {
  transition: all 0.3s cubic-bezier(0.16, 1, 0.3, 1);
}

.toast-fade-enter-from {
  opacity: 0;
  transform: translateY(-16px) scale(0.95);
}

.toast-fade-leave-to {
  opacity: 0;
  transform: translateY(-10px) scale(0.95);
}

/* ── 課程選擇頁（course chooser，iOS 主畫面風格）────────────── */
/* 頂層入口頁採核准 mockup（ios_style_chooser.html）之原生 iOS 桌布值，跨主題一致 */
.course-chooser {
  min-height: 100vh;
  padding: 88px 14px 36px;
  color: #fff;
  background:
    linear-gradient(rgba(20, 18, 28, 0.35), rgba(20, 18, 28, 0.35)),
    radial-gradient(120% 80% at 18% 12%, #4b3b6e 0%, transparent 55%),
    radial-gradient(100% 70% at 88% 22%, #8a4a52 0%, transparent 52%),
    radial-gradient(120% 90% at 50% 100%, #1e3350 0%, transparent 60%),
    linear-gradient(160deg, #241f38 0%, #17151f 60%, #0d0f16 100%);
  background-attachment: fixed;
}

.course-chooser-inner {
  width: 100%;
  max-width: 720px;
  margin: 0 auto;
  box-sizing: border-box; /* padding/border 含入寬度，避免手機水平溢出（Codex review P2） */
  display: flex;
  flex-direction: column;
  gap: 18px;
  padding: 20px 16px 26px;
  border-radius: 32px;
  background: rgba(120, 118, 128, 0.22);
  backdrop-filter: blur(26px) saturate(1.35);
  -webkit-backdrop-filter: blur(26px) saturate(1.35);
  border: 1px solid rgba(255, 255, 255, 0.14);
}

.chooser-header h1 {
  margin: 0 0 4px;
  font-size: 1.7rem;
  font-weight: 800;
  letter-spacing: 0.5px;
  color: #fff;
  text-shadow: 0 2px 10px rgba(0, 0, 0, 0.5);
  font-family: var(--font-serif);
}

.chooser-subtitle {
  margin: 0;
  font-size: 0.85rem;
  color: #cbc7d6;
}

.chooser-section-label {
  display: block;
  margin-bottom: 8px;
  font-size: 0.78rem;
  letter-spacing: 0.08em;
  color: #cbc7d6;
}

.chooser-recent-list {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.recent-choice {
  padding: 6px 14px;
  border-radius: 999px;
  border: 1px solid rgba(255, 255, 255, 0.16);
  background: rgba(255, 255, 255, 0.1);
  color: #fff;
  font-size: 0.85rem;
  cursor: pointer;
  transition: var(--transition-smooth);
}

.recent-choice:hover:not(:disabled) {
  border-color: #fff;
}

.chooser-search input {
  width: 100%;
  box-sizing: border-box;
  padding: 10px 16px;
  border-radius: 999px;
  border: 1px solid rgba(255, 255, 255, 0.18);
  background: rgba(255, 255, 255, 0.1);
  color: #fff;
  font-size: 1rem;
  font-family: var(--font-serif);
}

.chooser-search input::placeholder {
  color: rgba(255, 255, 255, 0.55);
}

.chooser-search input:focus {
  outline: 2px solid rgba(255, 255, 255, 0.5);
  outline-offset: 1px;
  border-color: transparent;
}

.course-choice-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
  gap: 14px 10px;
}

.course-choice {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 8px;
  text-align: left;
  padding: 12px;
  border-radius: 18px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  background: rgba(255, 255, 255, 0.06);
  color: #fff;
  cursor: pointer;
  transition: var(--transition-smooth);
  font-family: var(--font-serif);
}

.course-choice:hover:not(:disabled) {
  background: rgba(255, 255, 255, 0.12);
  transform: translateY(-2px);
}

.course-choice-icon {
  width: 62px;
  height: 62px;
  border-radius: 15px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 27px;
  background: var(--accent-color);
  box-shadow: 0 3px 10px rgba(0, 0, 0, 0.32), inset 0 1px 0 rgba(255, 255, 255, 0.22);
}

.course-choice-label {
  font-size: 0.85rem;
  font-weight: 700;
  line-height: 1.3;
  color: #fff;
}

.course-choice-badge {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;
  font-size: 0.7rem;
  color: #cbc7d6;
}

.course-media-badge {
  font-size: 0.8rem;
  opacity: 0.9;
}

.course-choice-desc {
  font-size: 0.72rem;
  line-height: 1.5;
  color: rgba(255, 255, 255, 0.72);
  display: -webkit-box;
  -webkit-line-clamp: 3;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.chooser-empty {
  margin: 0;
  padding: 24px 0;
  text-align: center;
  color: #cbc7d6;
  grid-column: 1 / -1;
}

.chooser-footer {
  border-top: 1px solid rgba(255, 255, 255, 0.14);
  padding-top: 14px;
}

.chooser-footer p {
  margin: 0;
  font-size: 0.75rem;
  color: rgba(255, 255, 255, 0.6);
}

.chooser-secret {
  margin-bottom: 12px;
  padding: 10px 12px;
  border: 1px solid rgba(255, 255, 255, 0.14);
  border-radius: var(--radius-sm);
  background: rgba(255, 255, 255, 0.04);
  color: #fff;
}

.chooser-secret-form {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.chooser-secret-label {
  font-size: 0.8rem;
  color: rgba(255, 255, 255, 0.8);
}

.chooser-secret-row {
  display: flex;
  gap: 8px;
  align-items: center;
}

.chooser-secret-row input {
  flex: 1;
  min-width: 0;
  min-height: 40px;
  padding: 8px 12px;
  border-radius: var(--radius-sm);
  border: 1px solid rgba(255, 255, 255, 0.22);
  background: rgba(255, 255, 255, 0.08);
  color: #fff;
  font-size: 0.9rem;
}

.chooser-secret-row input::placeholder {
  color: rgba(255, 255, 255, 0.5);
}

.chooser-secret-btn {
  min-height: 40px;
  padding: 8px 16px;
  border-radius: var(--radius-sm);
  border: 1px solid rgba(255, 255, 255, 0.22);
  background: rgba(255, 255, 255, 0.1);
  color: #fff;
  font-size: 0.85rem;
  cursor: pointer;
}

.chooser-secret-btn:hover {
  background: rgba(255, 255, 255, 0.18);
}

.chooser-footer .chooser-secret-status {
  margin: 0 0 8px;
  font-size: 0.8rem;
  color: #fff;
}

.chooser-secret-error {
  margin: 6px 0 0;
  font-size: 0.78rem;
  color: #ffb4a8;
}

.chooser-footer .chooser-secret-note {
  margin: 8px 0 0;
  font-size: 0.72rem;
  color: rgba(255, 255, 255, 0.55);
}

/* ── 玻璃返回鈕（核准值：44×88 r22 深灰半透明＋白箭頭，跨三主題一致）── */
.glass-back-btn {
  position: fixed;
  top: 64px;
  right: 8px;
  width: 44px;
  height: 88px;
  border-radius: 22px;
  background: rgba(58, 56, 60, 0.42);
  backdrop-filter: blur(14px) saturate(1.3);
  -webkit-backdrop-filter: blur(14px) saturate(1.3);
  border: 1px solid rgba(255, 255, 255, 0.16);
  box-shadow: 0 4px 18px rgba(0, 0, 0, 0.35);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0;
  z-index: 60;
  cursor: pointer;
}

.glass-back-btn svg {
  width: 22px;
  height: 22px;
  stroke: #fff;
  stroke-width: 3.2;
  fill: none;
  stroke-linecap: round;
  stroke-linejoin: round;
  filter: drop-shadow(0 1px 2px rgba(0, 0, 0, 0.4));
}

.glass-back-btn:active {
  transform: scale(0.96);
}

/* 閱讀頁玻璃鈕：桌機由 header 右群導航，僅手機顯示 */
.glass-back-reader {
  top: 12px;
  display: none;
}

@media (max-width: 768px) {
  .glass-back-reader {
    display: flex;
    top: calc(env(safe-area-inset-top, 0px) + 12px);
    right: max(8px, env(safe-area-inset-right, 0px));
    z-index: 140;
  }

  .youtube-player-container.is-floating {
    width: min(240px, 60vw);
    right: 10px;
  }
}

/* Stage 2 mobile safety rails: keep the header/search and reader actions in
   separate, reserved regions so fixed controls cannot cover key text. */
.search-icon svg,
.breadcrumb-icon svg,
.toc-anchor-icon svg {
  display: block;
  width: 1.1em;
  height: 1.1em;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.toc-anchor-icon svg { width: 1em; height: 1em; }

/* 浮動操作單一入口：.floating-actions-entry（回到播放處＋收合/展開 chevron）為常駐，
   .floating-actions-menu（狀態 chip＋跳到提綱位置）展開時顯示、收合時以 hidden 保留節點。 */
.floating-reader-actions {
  position: fixed;
  right: 24px;
  bottom: calc(var(--player-height, 80px) + 16px);
  z-index: 120;
  display: flex;
  /* DOM 為「入口 → 選單」，column-reverse 讓選單視覺上位於入口上方。 */
  flex-direction: column-reverse;
  align-items: flex-end;
  gap: 8px;
  max-width: min(360px, calc(100vw - 24px));
  pointer-events: none;
}

.floating-actions-entry,
.floating-actions-menu {
  display: flex;
  align-items: center;
  gap: 6px;
  max-width: 100%;
  pointer-events: none;
}

.floating-actions-menu {
  flex-direction: column;
  align-items: flex-end;
  gap: 8px;
}

/* 收合時保留節點（aria-controls 指向的目標必須存在）但隱藏；hidden 屬性優先於 display:flex。 */
.floating-actions-menu[hidden] { display: none; }

.floating-reader-actions .floating-fab,
.floating-reader-actions .scroll-lock-indicator {
  position: static;
  transform: none;
  bottom: auto;
  right: auto;
  left: auto;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: max-content;
  max-width: 100%;
  min-height: 40px;
  box-sizing: border-box;
  margin: 0;
  padding: 8px 16px;
  pointer-events: auto;
  white-space: nowrap;
  animation: none;
}

.floating-reader-actions .scroll-lock-indicator {
  background-color: var(--primary-color);
  border-radius: 20px;
  color: #fff;
  font-size: 0.78rem;
  font-weight: 500;
  /* 純狀態文字，不擋下方句子點擊。 */
  pointer-events: none;
}

.floating-reader-actions .floating-fab-toggle {
  width: 40px;
  min-width: 40px;
  padding: 8px 0;
}

.floating-reader-actions .floating-fab-toggle svg { display: block; }

.rate-btn,
.toc-trigger-btn {
  white-space: nowrap;
  flex-shrink: 0;
}

@media (max-width: 768px) {
  .app-header.mobile-reader-header {
    height: auto;
    min-height: 0;
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    grid-template-areas: "header-left" "header-search";
    align-items: stretch;
    gap: 8px;
    padding: calc(8px + env(safe-area-inset-top, 0px)) 64px 8px 10px;
  }

  .mobile-reader-header .header-left {
    grid-area: header-left;
    min-width: 0;
    overflow: hidden;
  }

  .mobile-reader-header .header-left .overview-trigger-btn,
  .mobile-reader-header .header-right {
    display: none;
  }

  .mobile-reader-header .brand,
  .mobile-reader-header .brand-title {
    min-width: 0;
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .mobile-reader-header .header-center {
    grid-area: header-search;
    width: 100%;
    max-width: none;
    min-width: 0;
    margin: 0;
  }

  .mobile-reader-header .search-box {
    width: 100%;
    max-width: none;
    min-height: 42px;
    box-sizing: border-box;
  }

  .floating-reader-actions {
    right: max(12px, env(safe-area-inset-right, 0px));
    bottom: calc(var(--player-height, 80px) + env(safe-area-inset-bottom, 0px) + 12px);
    max-width: calc(100vw - 24px);
    align-items: flex-end;
  }

  .floating-reader-actions .floating-fab,
  .floating-reader-actions .scroll-lock-indicator {
    min-height: 42px;
    padding: 9px 12px;
    font-size: 0.78rem;
  }

  .floating-reader-actions .floating-fab-toggle {
    width: 42px;
    min-width: 42px;
    padding: 9px 0;
  }

  .fixed-player {
    padding-bottom: calc(8px + env(safe-area-inset-bottom, 0px));
  }

  .global-toast-banner {
    top: calc(var(--reader-header-height, var(--header-height, 56px)) + env(safe-area-inset-top, 0px) + 8px);
    left: 12px;
    right: 12px;
    max-width: none;
  }
}

@media (max-width: 560px) {
  .course-chooser {
    padding: 72px 10px 24px;
  }

  .chooser-header h1 {
    font-size: 1.5rem;
  }
}

/* Reader UX P0/P1/P2: explicit groups remain available in the mobile disclosure. */
.app-header{height:auto;min-height:var(--header-height);flex-wrap:wrap;padding-block:6px}
.header-tools{min-width:0;flex:1 1 100%}
.header-tools>summary{display:none;cursor:pointer;min-height:44px;align-content:center}
.header-tools:not([open])>.header-right{display:none}
.header-right{justify-content:flex-end;flex-wrap:wrap}
.header-group{display:flex;align-items:center;flex-wrap:wrap;gap:6px;border-inline-start:1px solid var(--border-color);padding-inline:8px}
.header-group-label,.search-scope{color:var(--text-muted);font-size:.8rem;font-weight:700;white-space:nowrap}
.cross-search-group{display:flex;align-items:center;gap:4px}
.search-scope{padding-inline:4px}
.results-count{white-space:nowrap}
.search-box input:focus-visible{outline:3px solid var(--text-main);outline-offset:3px}
.sentence-time::before{content:attr(data-time-label)}
.sentence-time{font:inherit;font-size:.75em;color:var(--text-muted);background:var(--card-bg);border:1px solid var(--text-muted);border-radius:4px;margin-inline-end:4px;cursor:pointer;min-height:28px}
.sentence.active,.proofread-row.active{box-shadow:inset 4px 0 var(--accent-color)}
.sentence.search-matched{text-decoration:underline dotted;text-underline-offset:.25em}
.sentence.search-focused{outline:2px dashed var(--text-main);outline-offset:2px}
@media(max-width:768px){
 .app-header.mobile-reader-header{grid-template-areas:"header-left" "header-search" "header-tools"}
 .mobile-reader-header .header-tools{grid-area:header-tools}
 .header-tools>summary{display:block}
 .mobile-reader-header .header-right{display:flex;max-height:38vh;overflow:auto;justify-content:flex-start}
 .header-tools:not([open])>.header-right{display:none}
 .header-right .header-btn,.header-right .theme-selector,.header-right .font-controls{display:inline-flex;align-items:center;min-height:44px}
 .header-group{width:100%;padding-block:4px}
 .header-right .overview-trigger-btn{display:inline-flex}
 .mobile-reader-header .header-center{gap:4px}
 .cross-search-group .header-group-label{display:none}
 .search-icon{display:none}
 .search-nav-tools{gap:2px}
 .search-box input{width:100%;min-width:0}
 .search-box{gap:2px}
}

/* 精簡播放控制（P0-1）：只在 ≤430px 兩列配置出現，桌面維持原生音訊／YouTube 控制。 */
.compact-media-controls { display: none; }
/* 第二列左欄容器：桌面用 display:contents 讓倍速／靜音仍是 .player-controls 的直接 flex 子項。 */
.compact-aux-controls { display: contents; }
.compact-mute-btn { display: none; }
.player-status-slot { display: inline-flex; align-items: center; gap: 8px; min-width: 0; }
.player-current-sentence { display: none; }

/* P0-1：≤430px 手機播放器兩列配置
   第一列：上一講 ／ 播放控制＋進度＋時間 ／ 下一講
   第二列：倍速 ／ 當前句 ／ 科判
   說明：第二列中欄放「當前句」（卡片原文把它列在第一列項目中），因為 320px 下第一列
   固定控件已佔滿（上一講 48 + 下一講 48 + 播放鈕 32 + 時間 62 + 間距 18 = 208px，
   320 視口扣掉左右 16px padding 後僅剩 304px）。 */
@media (max-width: 430px) {
  .fixed-player {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    grid-template-rows: auto auto;
    align-content: center;
    justify-content: stretch;
    gap: 4px 6px;
    height: var(--player-height);
    padding: 6px 8px calc(6px + env(safe-area-inset-bottom, 0px));
    box-sizing: border-box;
  }

  .player-controls { display: contents; }

  #prev-session-btn { grid-column: 1; grid-row: 1; }
  #next-session-btn { grid-column: 3; grid-row: 1; }

  .compact-media-controls {
    display: flex;
    grid-column: 2;
    grid-row: 1;
    align-items: center;
    gap: 6px;
    min-width: 0;
    width: 100%;
  }

  /* 第二列左欄：倍速＋靜音同欄並排（≤430px 原生音訊控制隱藏後的音量接手點）。 */
  .compact-aux-controls {
    display: flex;
    grid-column: 1;
    grid-row: 2;
    align-items: center;
    gap: 4px;
    justify-self: start;
    min-width: 0;
  }

  .compact-mute-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 32px;
    height: 32px;
    flex: 0 0 auto;
    padding: 0;
    font-size: 0.85rem;
    line-height: 1;
    background: none;
    border: 1px solid var(--border-color);
    border-radius: var(--radius-sm);
    color: var(--text-main);
    cursor: pointer;
  }

  .compact-mute-btn[aria-pressed='true'] { border-color: var(--accent-color); }

  #playback-rate-btn { justify-self: start; flex-shrink: 0; }
  .player-status-slot { grid-column: 2; grid-row: 2; min-width: 0; overflow: hidden; }
  #toc-drawer-trigger { grid-column: 3; grid-row: 2; justify-self: end; }

  .player-current-sentence {
    display: block;
    flex: 1 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 0.78rem;
    color: var(--text-muted);
  }

  .nav-session-btn,
  .rate-btn,
  .toc-trigger-btn { padding: 6px 8px; font-size: 0.8rem; white-space: nowrap; }
  .compact-play-btn { width: 32px; height: 32px; flex: 0 0 auto; font-size: 0.8rem; }
  .compact-seek-slider { flex: 1 1 auto; width: auto; min-width: 40px; height: 6px; }
  .compact-time-readout { flex: 0 0 auto; font-size: 0.7rem; white-space: nowrap; }
  .audio-loading-status { flex: 0 0 auto; font-size: 0.7rem; white-space: nowrap; }

  /* 原生音訊與 YouTube 控制條改由精簡控制接手；DOM 保留（id／aria 不變）。 */
  .native-audio,
  .custom-media-controls { display: none !important; }
}

/* 手機窄視口：科判祖先鏈單行、閱讀提醒收一行、上方 chrome 收緊，讓 390 首屏看到第一句逐字稿（試驗場 F1） */
@media (max-width: 768px) {
  .sticky-doctrinal-bar {
    flex-wrap: nowrap;
    overflow: hidden;
    padding: 6px 12px;
    margin-bottom: 6px;
  }
  .chain-crumb {
    flex-shrink: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .app-header.mobile-reader-header {
    gap: 6px;
    padding-top: calc(4px + env(safe-area-inset-top, 0px));
    padding-bottom: 4px;
  }
  .main-reader {
    padding-top: 8px;
  }
  .reader-breadcrumb {
    display: none; /* 手機版與下方文章標題重複，首屏留給正文（F1） */
  }
  .reader-prep {
    margin-bottom: 8px;
  }
  .reader-prep-summary {
    min-height: 36px;
    padding: 4px 10px;
  }
  .session-article-header {
    margin-bottom: 8px;
    padding-bottom: 4px;
  }
  .session-article-title {
    margin-bottom: 6px;
  }
  .session-article-meta {
    flex-wrap: nowrap;
    overflow-x: auto;
    gap: 6px;
    scrollbar-width: none;
  }
  .session-article-meta > * {
    flex-shrink: 0;
    white-space: nowrap;
  }
  .session-article-meta::-webkit-scrollbar {
    display: none;
  }
  .session-header-actions {
    margin-top: 4px;
  }
  :deep(.session-reader-notice) {
    --notice-lines: 1;
    display: flex;
    align-items: flex-start;
    gap: 8px;
    padding: 4px 8px;
  }
  :deep(.session-reader-notice .reader-notice-text) {
    flex: 1 1 auto;
    min-width: 0;
  }
  :deep(.session-reader-notice button) {
    flex: 0 0 auto;
    margin-top: 0;
  }
  .transcript-heading {
    margin: 8px 0 6px;
  }
  .toc-anchor-card {
    margin: 4px 0;
  }
  .paragraph-block {
    margin-bottom: 12px;
  }
}

</style>
