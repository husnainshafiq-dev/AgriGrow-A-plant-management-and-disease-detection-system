import { useEffect, useState, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "./context/AuthContext";
import { useLanguage } from "./context/LanguageContext";
import "./Community.css";

const BLOG_CATEGORIES = [
    ["disease-treatment", "Disease Treatment", "🩺"],
    ["crop-guides", "Crop Guides", "🌾"],
    ["soil-care", "Soil Care", "🌱"],
    ["weather-tips", "Weather Tips", "⛅"],
    ["success-stories", "Success Stories", "🏆"],
    ["general", "General Farming", "🚜"],
];
const BLOG_CATEGORY_KEYS = {
    "disease-treatment": "diseaseTreatment",
    "crop-guides": "cropGuides",
    "soil-care": "soilCare",
    "weather-tips": "weatherTips",
    "success-stories": "successStories",
    general: "generalFarming",
};

const emptyPost = {
    title: "",
    authorName: "",
    submitterEmail: "",
    category: "general",
    tags: "",
    excerpt: "",
    coverImage: "",
    content: "",
};

const emptyThread = {
    title: "",
    authorName: "",
    authorEmail: "",
    categorySlug: "general-farming",
    body: "",
};

function Community({ onBack }) {
    const { user, isAuthenticated } = useAuth();
    const { t } = useLanguage();
    const navigate = useNavigate();

    // Active tab: 'blog' | 'forum' | 'submit' | 'notifications'
    const [tab, setTab] = useState("blog");
    const [notice, setNotice] = useState(null); // { type: 'success' | 'error', message: string }
    const [loading, setLoading] = useState(false);

    // Blog states
    const [posts, setPosts] = useState([]);
    const [selectedPost, setSelectedPost] = useState(null);
    const [postForm, setPostForm] = useState(emptyPost);
    const [blogCategory, setBlogCategory] = useState("all");
    const [blogSearch, setBlogSearch] = useState("");
    const [commentText, setCommentText] = useState("");
    const [commentAuthor, setCommentAuthor] = useState("");
    const [submittingComment, setSubmittingComment] = useState(false);

    // Forum states
    const [categories, setCategories] = useState([]);
    const [threads, setThreads] = useState([]);
    const [selectedThread, setSelectedThread] = useState(null);
    const [replies, setReplies] = useState([]);
    const [threadForm, setThreadForm] = useState(emptyThread);
    const [replyBody, setReplyBody] = useState("");
    const [replyAuthor, setReplyAuthor] = useState("");
    const [submittingReply, setSubmittingReply] = useState(false);
    const [forumCategory, setForumCategory] = useState("all");
    const [forumFilter, setForumFilter] = useState("all"); // 'all' | 'solved' | 'open'
    const [forumSearch, setForumSearch] = useState("");

    // Submit type selector inside submit tab
    const [submitType, setSubmitType] = useState("guide"); // 'guide' | 'thread'

    // Notifications state
    const [notificationEmail, setNotificationEmail] = useState("");
    const [notifications, setNotifications] = useState([]);
    const [notifLoading, setNotifLoading] = useState(false);

    // Autofill user details when authenticated
    useEffect(() => {
        if (isAuthenticated && user) {
            setPostForm(prev => ({
                ...prev,
                authorName: prev.authorName || user.name || "",
                submitterEmail: prev.submitterEmail || user.email || ""
            }));
            setThreadForm(prev => ({
                ...prev,
                authorName: prev.authorName || user.name || "",
                authorEmail: prev.authorEmail || user.email || ""
            }));
            setNotificationEmail(prev => prev || user.email || "");
            setCommentAuthor(prev => prev || user.name || "");
            setReplyAuthor(prev => prev || user.name || "");
        }
    }, [isAuthenticated, user]);

    const flash = (message, type = "success") => {
        setNotice({ type, message });
        setTimeout(() => setNotice(null), 4000);
    };

    const api = async (url, options = {}) => {
        const res = await fetch(url, {
            credentials: "include",
            ...options,
            headers: {
                ...(options.body ? { "Content-Type": "application/json" } : {}),
                ...(options.headers || {}),
            },
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || data.error) {
            throw new Error(data.error || data.message || "Request failed");
        }
        return data.data || data;
    };

    const loadBlog = async () => {
        try {
            const data = await api("/api/blog/posts");
            setPosts(data.posts || []);
        } catch (err) {
            console.error("Failed to load blog posts:", err);
        }
    };

    const loadForum = async () => {
        try {
            const [catData, threadData] = await Promise.all([
                api("/api/forum/categories"),
                api("/api/forum/threads"),
            ]);
            setCategories(catData.categories || []);
            setThreads(threadData.threads || []);
            if ((catData.categories || []).length && !threadForm.categorySlug) {
                setThreadForm(prev => ({ ...prev, categorySlug: catData.categories[0].slug }));
            }
        } catch (err) {
            console.error("Failed to load forum:", err);
        }
    };

    useEffect(() => {
        loadBlog();
        loadForum();
    }, []);

    // Filtered Blog Posts
    const filteredPosts = useMemo(() => {
        return posts.filter(post => {
            const matchesCat = blogCategory === "all" || post.category === blogCategory;
            const matchesSearch = !blogSearch.trim() ||
                post.title.toLowerCase().includes(blogSearch.toLowerCase()) ||
                (post.excerpt && post.excerpt.toLowerCase().includes(blogSearch.toLowerCase())) ||
                (post.tags && post.tags.some(t => t.toLowerCase().includes(blogSearch.toLowerCase())));
            return matchesCat && matchesSearch;
        });
    }, [posts, blogCategory, blogSearch]);

    // Filtered Forum Threads
    const filteredThreads = useMemo(() => {
        return threads.filter(thread => {
            const matchesCat = forumCategory === "all" ||
                thread.category?.slug === forumCategory ||
                thread.categorySlug === forumCategory;
            const matchesStatus = forumFilter === "all" ||
                (forumFilter === "solved" && thread.isSolved) ||
                (forumFilter === "open" && !thread.isSolved);
            const matchesSearch = !forumSearch.trim() ||
                thread.title.toLowerCase().includes(forumSearch.toLowerCase()) ||
                thread.body.toLowerCase().includes(forumSearch.toLowerCase());
            return matchesCat && matchesStatus && matchesSearch;
        });
    }, [threads, forumCategory, forumFilter, forumSearch]);

    // Statistics
    const stats = useMemo(() => {
        const solvedCount = threads.filter(t => t.isSolved).length;
        const solvedPct = threads.length > 0 ? Math.round((solvedCount / threads.length) * 100) : 85;
        return {
            guideCount: posts.length,
            threadCount: threads.length,
            solvedPct,
            memberCount: "3,500+"
        };
    }, [posts, threads]);

    // Handlers for Blog
    const openPost = async (slug) => {
        const cached = posts.find(p => p.slug === slug);
        if (cached) {
            setSelectedPost(cached);
        }
        try {
            const data = await api(`/api/blog/posts/${slug}`);
            setSelectedPost(data.post);
            setPosts(prev => prev.map(p => (p.slug === slug || p._id === data.post._id) ? { ...p, ...data.post } : p));
        } catch (err) {
            flash(err.message, "error");
        }
    };

    const submitBlogPost = async (event) => {
        event.preventDefault();
        setLoading(true);
        try {
            await api("/api/blog/posts", {
                method: "POST",
                body: JSON.stringify(postForm),
            });
            setPostForm(emptyPost);
            flash("Field Guide submitted successfully! It will appear once approved by an agronomist.");
            setTab("blog");
            loadBlog();
        } catch (err) {
            flash(err.message, "error");
        } finally {
            setLoading(false);
        }
    };

    const handleAddComment = async (e) => {
        e.preventDefault();
        if (!isAuthenticated) {
            flash("Please log in to post a comment", "error");
            navigate("/login?redirect=" + encodeURIComponent("/community"));
            return;
        }
        if (!selectedPost || !commentText.trim()) return;
        setSubmittingComment(true);
        const text = commentText.trim();
        const author = commentAuthor.trim() || user?.name || "Community Farmer";

        // Optimistic local comment for immediate display
        const tempId = "temp-" + Date.now();
        const optimisticComment = {
            _id: tempId,
            content: text,
            authorName: author,
            createdAt: new Date().toISOString()
        };

        // 1. Instantly display in the reader modal
        setSelectedPost(prev => ({
            ...prev,
            comments: [...(prev.comments || []), optimisticComment]
        }));

        // 2. Instantly increment the comments badge on the card in the main list
        setPosts(prev => prev.map(p => {
            if (p.slug === selectedPost.slug || p._id === selectedPost._id) {
                return {
                    ...p,
                    comments: [...(p.comments || []), optimisticComment]
                };
            }
            return p;
        }));

        setCommentText("");

        try {
            const res = await api(`/api/blog/posts/${selectedPost.slug}/comments`, {
                method: "POST",
                body: JSON.stringify({
                    content: text,
                    authorName: author,
                    authorEmail: user?.email || ""
                }),
            });
            flash("Comment posted successfully!");

            const finalComments = res.comments || (res.comment ? [...(selectedPost.comments || []).filter(c => c._id !== tempId), res.comment] : null);

            if (finalComments) {
                setSelectedPost(prev => ({
                    ...prev,
                    comments: finalComments
                }));
                setPosts(prev => prev.map(p => {
                    if (p.slug === selectedPost.slug || p._id === selectedPost._id) {
                        return {
                            ...p,
                            comments: finalComments
                        };
                    }
                    return p;
                }));
            }
        } catch (err) {
            // Revert optimistic update on failure
            setSelectedPost(prev => ({
                ...prev,
                comments: (prev.comments || []).filter(c => c._id !== tempId)
            }));
            setPosts(prev => prev.map(p => {
                if (p.slug === selectedPost.slug || p._id === selectedPost._id) {
                    return {
                        ...p,
                        comments: (p.comments || []).filter(c => c._id !== tempId)
                    };
                }
                return p;
            }));
            flash(err.message, "error");
        } finally {
            setSubmittingComment(false);
        }
    };

    // Handlers for Forum
    const openThread = async (slug) => {
        const cached = threads.find(t => t.slug === slug);
        if (cached) {
            setSelectedThread(cached);
        }
        try {
            const data = await api(`/api/forum/threads/${slug}`);
            setSelectedThread(data.thread);
            setReplies(data.replies || []);
            setThreads(prev => prev.map(t => (t.slug === slug || t._id === data.thread._id) ? { ...t, ...data.thread } : t));
        } catch (err) {
            flash(err.message, "error");
        }
    };

    const submitThread = async (event) => {
        event.preventDefault();
        setLoading(true);
        try {
            await api("/api/forum/threads", {
                method: "POST",
                body: JSON.stringify(threadForm),
            });
            setThreadForm({ ...emptyThread, categorySlug: categories[0]?.slug || "general-farming" });
            flash("Discussion thread submitted successfully!");
            setTab("forum");
            loadForum();
        } catch (err) {
            flash(err.message, "error");
        } finally {
            setLoading(false);
        }
    };

    const submitReply = async (event) => {
        event.preventDefault();
        if (!selectedThread || !replyBody.trim()) return;
        setSubmittingReply(true);
        const text = replyBody.trim();
        const author = replyAuthor.trim() || user?.name || "Community Member";

        const tempId = "temp-reply-" + Date.now();
        const optimisticReply = {
            _id: tempId,
            body: text,
            authorName: author,
            createdAt: new Date().toISOString(),
            isSolution: false,
            guestUpvoteCount: 0
        };

        // 1. Instantly display in replies list
        setReplies(prev => [...prev, optimisticReply]);
        setSelectedThread(prev => ({ ...prev, replyCount: (prev.replyCount || 0) + 1 }));

        // 2. Instantly increment reply counter on thread card in forum list
        setThreads(prev => prev.map(t => {
            if (t.slug === selectedThread.slug || t._id === selectedThread._id) {
                return { ...t, replyCount: (t.replyCount || 0) + 1 };
            }
            return t;
        }));

        setReplyBody("");

        try {
            const res = await api(`/api/forum/threads/${selectedThread.slug}/replies`, {
                method: "POST",
                body: JSON.stringify({
                    body: text,
                    authorName: author,
                    authorEmail: user?.email || ""
                }),
            });
            flash("Reply added to discussion!");
            if (res.reply) {
                setReplies(prev => prev.map(r => r._id === tempId ? res.reply : r));
            }
        } catch (err) {
            setReplies(prev => prev.filter(r => r._id !== tempId));
            setSelectedThread(prev => ({ ...prev, replyCount: Math.max((prev.replyCount || 1) - 1, 0) }));
            setThreads(prev => prev.map(t => {
                if (t.slug === selectedThread.slug || t._id === selectedThread._id) {
                    return { ...t, replyCount: Math.max((t.replyCount || 1) - 1, 0) };
                }
                return t;
            }));
            flash(err.message, "error");
        } finally {
            setSubmittingReply(false);
        }
    };

    const handleUpvoteThread = async (threadId) => {
        try {
            await api(`/api/forum/threads/${threadId}/upvote`, { method: "POST" });
            setThreads(prev => prev.map(t => {
                if (t._id === threadId) {
                    return { ...t, guestUpvoteCount: (t.guestUpvoteCount || 0) + 1 };
                }
                return t;
            }));
            if (selectedThread && selectedThread._id === threadId) {
                setSelectedThread(prev => ({ ...prev, guestUpvoteCount: (prev.guestUpvoteCount || 0) + 1 }));
            }
            flash("Upvoted discussion!");
        } catch (err) {
            flash(err.message, "error");
        }
    };

    const reportItem = async (targetType, targetId) => {
        const reason = window.prompt("Reason for reporting this content (e.g. spam, misinformation):", "Inappropriate content");
        if (!reason) return;
        try {
            await api("/api/forum/reports", {
                method: "POST",
                body: JSON.stringify({ targetType, targetId, reason: "other", details: reason }),
            });
            flash("Report submitted to AgriGrow moderators for review.");
        } catch (err) {
            flash(err.message, "error");
        }
    };

    const loadNotifications = async () => {
        if (!notificationEmail.trim()) {
            flash("Please enter the email address used for submissions.", "error");
            return;
        }
        setNotifLoading(true);
        try {
            const data = await api(`/api/blog/notifications?email=${encodeURIComponent(notificationEmail.trim())}`);
            setNotifications(data.notifications || []);
        } catch (err) {
            flash(err.message, "error");
        } finally {
            setNotifLoading(false);
        }
    };

    // If user is not authenticated, show login required gate
    if (!isAuthenticated) {
        return (
            <div className="community-page">
                <header className="community-header-hero">
                    <div className="community-container">
                        <div className="community-hero-content">
                            <h1>🌾 {t("communityUi.title")}</h1>
                            <p className="community-tagline">
                                {t("communityUi.tagline")}
                            </p>
                        </div>
                    </div>
                </header>
                <div className="community-container auth-gate-container">
                    <div className="auth-gate-card glass-panel">
                        <div className="auth-gate-icon">👥</div>
                        <h2>{t("communityUi.title")}</h2>
                        <p className="auth-gate-desc">
                            {t("communityUi.authHint")}
                        </p>
                        <div className="auth-gate-actions">
                            <button
                                type="button"
                                onClick={() => navigate("/login?redirect=" + encodeURIComponent("/community"))}
                                className="btn-primary auth-gate-btn"
                            >
                                🔐 {t("communityUi.login")}
                            </button>
                            <button
                                type="button"
                                onClick={() => navigate("/register?redirect=" + encodeURIComponent("/community"))}
                                className="btn-secondary auth-gate-btn"
                            >
                                🌱 {t("communityUi.create")}
                            </button>
                        </div>
                    </div>
                </div>
            </div>
        );
    }

    return (
        <div className="community-page">
            {/* Ambient Lighting Mesh */}
            <div className="bg-blobs">
                <div className="blob blob-1"></div>
                <div className="blob blob-2"></div>
                <div className="blob blob-3"></div>
            </div>

            <div className="community-container">
                {/* Hero Header */}
                <header className="community-hero">
                    <div className="hero-top-row">
                        {onBack && (
                            <button className="back-btn" onClick={onBack} title={t("communityUi.back")}>
                                ← {t("communityUi.back")}
                            </button>
                        )}
                        <span className="community-live-badge">
                            <span className="pulse-dot"></span> {t("communityUi.active")}
                        </span>
                    </div>

                    <div className="hero-content">
                        <h1>{t("communityUi.title")}</h1>
                        <p className="hero-subtitle">
                            {t("communityUi.description")}
                        </p>

                        {/* Community Live Stats Bar */}
                        <div className="community-stats-bar">
                            <div className="stat-card">
                                <span className="stat-icon">📚</span>
                                <div className="stat-info">
                                    <span className="stat-val">{stats.guideCount}</span>
                                    <span className="stat-lbl">{t("communityUi.guides")}</span>
                                </div>
                            </div>
                            <div className="stat-card">
                                <span className="stat-icon">💬</span>
                                <div className="stat-info">
                                    <span className="stat-val">{stats.threadCount}</span>
                                    <span className="stat-lbl">{t("communityUi.discussions")}</span>
                                </div>
                            </div>
                            <div className="stat-card">
                                <span className="stat-icon">✅</span>
                                <div className="stat-info">
                                    <span className="stat-val">{stats.solvedPct}%</span>
                                    <span className="stat-lbl">{t("communityUi.solved")}</span>
                                </div>
                            </div>
                            <div className="stat-card">
                                <span className="stat-icon">👥</span>
                                <div className="stat-info">
                                    <span className="stat-val">{stats.memberCount}</span>
                                    <span className="stat-lbl">{t("communityUi.members")}</span>
                                </div>
                            </div>
                        </div>

                        {/* Fast Action CTA Buttons */}
                        <div className="hero-actions">
                            <button
                                className="cta-btn primary"
                                onClick={() => { setTab("forum"); setSubmitType("thread"); }}
                            >
                                💬 {t("communityUi.join")}
                            </button>
                            <button
                                className="cta-btn secondary"
                                onClick={() => { setTab("submit"); setSubmitType("guide"); }}
                            >
                                ✍️ {t("communityUi.publish")}
                            </button>
                        </div>
                    </div>
                </header>

                {/* Main Navigation Tabs */}
                <nav className="community-nav-tabs">
                    <button
                        className={`tab-btn ${tab === "blog" ? "active" : ""}`}
                        onClick={() => { setTab("blog"); setSelectedPost(null); }}
                    >
                        <span className="tab-icon">📖</span>
                        <span>{t("communityUi.guideArticles")}</span>
                        <span className="tab-count">{posts.length}</span>
                    </button>
                    <button
                        className={`tab-btn ${tab === "forum" ? "active" : ""}`}
                        onClick={() => { setTab("forum"); setSelectedThread(null); }}
                    >
                        <span className="tab-icon">💬</span>
                        <span>{t("communityUi.forum")}</span>
                        <span className="tab-count">{threads.length}</span>
                    </button>
                    <button
                        className={`tab-btn ${tab === "submit" ? "active" : ""}`}
                        onClick={() => setTab("submit")}
                    >
                        <span className="tab-icon">✍️</span>
                        <span>{t("communityUi.share")}</span>
                    </button>
                    <button
                        className={`tab-btn ${tab === "notifications" ? "active" : ""}`}
                        onClick={() => setTab("notifications")}
                    >
                        <span className="tab-icon">🔔</span>
                        <span>{t("communityUi.alerts")}</span>
                        {notifications.length > 0 && <span className="tab-count notif">{notifications.length}</span>}
                    </button>
                </nav>

                {/* Feedback Toast Notification */}
                {notice && (
                    <div className={`community-alert-banner ${notice.type === "success" ? "alert-success" : "alert-error"}`}>
                        <span>{notice.type === "success" ? "✓" : "⚠️"}</span>
                        <span>{notice.message}</span>
                    </div>
                )}

                {/* ============================================================== */}
                {/* 1. BLOG TAB: Educational Guides & Practical Advice */}
                {/* ============================================================== */}
                {tab === "blog" && (
                    <div className="tab-view-content">
                        {/* Search & Category Filter Bar */}
                        <div className="filter-controls-bar glass-panel">
                            <div className="search-box">
                                <span className="search-icon">🔍</span>
                                <input
                                    type="text"
                                    placeholder={t("communityUi.searchGuides")}
                                    value={blogSearch}
                                    onChange={(e) => setBlogSearch(e.target.value)}
                                />
                                {blogSearch && (
                                    <button className="clear-search-btn" onClick={() => setBlogSearch("")}>×</button>
                                )}
                            </div>

                            <div className="category-chips-list">
                                <button
                                    className={`category-chip ${blogCategory === "all" ? "active" : ""}`}
                                    onClick={() => setBlogCategory("all")}
                                >
                                    🌟 {t("communityUi.allGuides")}
                                </button>
                                {BLOG_CATEGORIES.map(([id, label, icon]) => (
                                    <button
                                        key={id}
                                        className={`category-chip ${blogCategory === id ? "active" : ""}`}
                                        onClick={() => setBlogCategory(id)}
                                    >
                                        <span>{icon}</span> {t(`communityUi.${BLOG_CATEGORY_KEYS[id]}`, label)}
                                    </button>
                                ))}
                            </div>
                        </div>

                        {/* Blog Posts Grid */}
                        {filteredPosts.length === 0 ? (
                            <div className="empty-state-panel glass-panel">
                                <span className="empty-emoji">🌾</span>
                                <h3>{t("communityUi.noGuides")}</h3>
                                <p>{t("communityUi.noGuidesHint")}</p>
                                <button className="btn-reset" onClick={() => { setBlogCategory("all"); setBlogSearch(""); }}>
                                    {t("communityUi.showGuides")}
                                </button>
                            </div>
                        ) : (
                            <div className="guides-cards-grid">
                                {filteredPosts.map(post => {
                                    const catInfo = BLOG_CATEGORIES.find(([id]) => id === post.category) || ["general", post.category, "🌾"];
                                    return (
                                        <article
                                            key={post._id}
                                            className="guide-card glass-panel"
                                            onClick={() => openPost(post.slug)}
                                        >
                                            <div className="guide-cover-wrapper">
                                                {post.coverImage ? (
                                                    <img src={post.coverImage} alt={post.title} className="guide-cover-img" />
                                                ) : (
                                                    <div className="guide-cover-fallback">
                                                        <span className="fallback-icon">{catInfo[2]}</span>
                                                    </div>
                                                )}
                                                <span className="guide-category-tag">
                                                    {catInfo[2]} {t(`communityUi.${BLOG_CATEGORY_KEYS[post.category]}`, catInfo[1])}
                                                </span>
                                            </div>

                                            <div className="guide-card-body">
                                                <h3 className="guide-title">{post.title}</h3>
                                                <p className="guide-excerpt">
                                                    {post.excerpt || post.content.slice(0, 140) + "..."}
                                                </p>

                                                {/* Tags */}
                                                {post.tags && post.tags.length > 0 && (
                                                    <div className="guide-tags">
                                                        {post.tags.slice(0, 3).map((tag, idx) => (
                                                            <span key={idx} className="tag-pill">#{tag}</span>
                                                        ))}
                                                    </div>
                                                )}

                                                <div className="guide-meta-footer">
                                                    <div className="author-details">
                                                        <div className="avatar-circle">
                                                            {(post.authorName || "AgriGrow")[0].toUpperCase()}
                                                        </div>
                                                        <div className="author-text">
                                                            <span className="author-name">{post.authorName}</span>
                                                            <span className="post-date">
                                                                {new Date(post.publishedAt || post.createdAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })}
                                                            </span>
                                                        </div>
                                                    </div>

                                                    <div className="guide-stats">
                                                        <span title="Views">👁️ {post.viewCount || 0}</span>
                                                        <span title="Comments">💬 {(post.comments || []).length}</span>
                                                    </div>
                                                </div>
                                            </div>
                                        </article>
                                    );
                                })}
                            </div>
                        )}
                    </div>
                )}

                {/* ============================================================== */}
                {/* 2. FORUM TAB: Interactive Discussions & Q&A */}
                {/* ============================================================== */}
                {tab === "forum" && (
                    <div className="tab-view-content">
                        {/* Forum Controls Bar */}
                        <div className="filter-controls-bar glass-panel">
                            <div className="search-box">
                                <span className="search-icon">🔍</span>
                                <input
                                    type="text"
                                    placeholder={t("communityUi.searchDiscussions")}
                                    value={forumSearch}
                                    onChange={(e) => setForumSearch(e.target.value)}
                                />
                                {forumSearch && (
                                    <button className="clear-search-btn" onClick={() => setForumSearch("")}>×</button>
                                )}
                            </div>

                            <div className="forum-dropdown-filters">
                                <select
                                    value={forumCategory}
                                    onChange={(e) => setForumCategory(e.target.value)}
                                    className="forum-select"
                                >
                                    <option value="all">📂 {t("communityUi.allCategories")}</option>
                                    {categories.map(c => (
                                        <option key={c._id} value={c.slug}>{c.name}</option>
                                    ))}
                                </select>

                                <div className="status-filter-pills">
                                    <button
                                        className={`status-pill ${forumFilter === "all" ? "active" : ""}`}
                                        onClick={() => setForumFilter("all")}
                                    >
                                        {t("communityUi.all")} ({threads.length})
                                    </button>
                                    <button
                                        className={`status-pill ${forumFilter === "solved" ? "active" : ""}`}
                                        onClick={() => setForumFilter("solved")}
                                    >
                                        ✅ {t("communityUi.solvedState")}
                                    </button>
                                    <button
                                        className={`status-pill ${forumFilter === "open" ? "active" : ""}`}
                                        onClick={() => setForumFilter("open")}
                                    >
                                        💬 {t("communityUi.open")}
                                    </button>
                                </div>

                                <button
                                    className="btn-new-thread"
                                    onClick={() => { setTab("submit"); setSubmitType("thread"); }}
                                >
                                    + {t("communityUi.start")}
                                </button>
                            </div>
                        </div>

                        {/* Forum Threads List */}
                        {filteredThreads.length === 0 ? (
                            <div className="empty-state-panel glass-panel">
                                <span className="empty-emoji">💬</span>
                                <h3>{t("communityUi.noDiscussions")}</h3>
                                <p>{t("communityUi.noDiscussionsHint")}</p>
                                <button
                                    className="cta-btn primary"
                                    onClick={() => { setTab("submit"); setSubmitType("thread"); }}
                                    style={{ marginTop: "12px" }}
                                >
                                    + {t("communityUi.startOne")}
                                </button>
                            </div>
                        ) : (
                            <div className="threads-list">
                                {filteredThreads.map(thread => {
                                    const catColor = thread.category?.color || "#10b981";
                                    const catName = thread.category?.name || t("communityUi.general");
                                    return (
                                        <article
                                            key={thread._id}
                                            className="thread-card glass-panel"
                                            onClick={() => openThread(thread.slug)}
                                        >
                                            <div className="thread-left-accent" style={{ backgroundColor: catColor }}></div>
                                            <div className="thread-content-wrap">
                                                <div className="thread-header-row">
                                                    <span className="thread-cat-badge" style={{ color: catColor, borderColor: catColor + "44", background: catColor + "14" }}>
                                                        {catName}
                                                    </span>
                                                    {thread.isSolved ? (
                                                        <span className="solved-badge">✓ {t("communityUi.solvedState")}</span>
                                                    ) : (
                                                        <span className="open-badge">💬 {t("communityUi.openDiscussion")}</span>
                                                    )}
                                                </div>

                                                <h3 className="thread-title">{thread.title}</h3>
                                                <p className="thread-snippet">{thread.body.slice(0, 160)}...</p>

                                                <div className="thread-footer-row">
                                                    <div className="thread-author-meta">
                                                        <span className="author-avatar-small">{(thread.authorName || "F")[0].toUpperCase()}</span>
                                                        <span>{thread.authorName}</span>
                                                        <span className="bullet-sep">•</span>
                                                        <span>{new Date(thread.lastActivityAt || thread.createdAt).toLocaleDateString()}</span>
                                                    </div>

                                                    <div className="thread-engagement-stats">
                                                        <button
                                                            type="button"
                                                            className="upvote-pill"
                                                            onClick={(e) => {
                                                                e.stopPropagation();
                                                                handleUpvoteThread(thread._id);
                                                            }}
                                                            title="Upvote this discussion"
                                                        >
                                                            ▲ {thread.guestUpvoteCount || thread.upvotes?.length || 0}
                                                        </button>
                                                        <span className="reply-count-pill">
                                                            💬 {thread.replyCount || 0} {thread.replyCount === 1 ? t("communityUi.reply") : t("communityUi.replies")}
                                                        </span>
                                                    </div>
                                                </div>
                                            </div>
                                        </article>
                                    );
                                })}
                            </div>
                        )}
                    </div>
                )}

                {/* ============================================================== */}
                {/* 3. SUBMIT TAB: Share a Guide or Start a Discussion */}
                {/* ============================================================== */}
                {tab === "submit" && (
                    <div className="tab-view-content">
                        <div className="submit-container glass-panel">
                            {/* Type Switcher */}
                            <div className="submit-type-selector">
                                <button
                                    type="button"
                                    className={`type-btn ${submitType === "guide" ? "active" : ""}`}
                                    onClick={() => setSubmitType("guide")}
                                >
                                    📖 {t("communityUi.submitGuide")}
                                </button>
                                <button
                                    type="button"
                                    className={`type-btn ${submitType === "thread" ? "active" : ""}`}
                                    onClick={() => setSubmitType("thread")}
                                >
                                    💬 {t("communityUi.startForum")}
                                </button>
                            </div>

                            {submitType === "guide" ? (
                                <form onSubmit={submitBlogPost} className="modern-form">
                                    <div className="form-info-notice">
                                        💡 <strong>{t("communityUi.growersTip")}</strong> {t("communityUi.growersTipText")}
                                    </div>

                                    <div className="form-group">
                                        <label>{t("communityUi.guideTitle")}</label>
                                        <input
                                            type="text"
                                            required
                                            placeholder={t("communityUi.guideTitleExample")}
                                            value={postForm.title}
                                            onChange={(e) => setPostForm({ ...postForm, title: e.target.value })}
                                        />
                                    </div>

                                    <div className="form-row">
                                        <div className="form-group">
                                            <label>{t("communityUi.author")}</label>
                                            <input
                                                type="text"
                                                required
                                                placeholder={t("communityUi.authorExample")}
                                                value={postForm.authorName}
                                                onChange={(e) => setPostForm({ ...postForm, authorName: e.target.value })}
                                            />
                                        </div>
                                        <div className="form-group">
                                            <label>{t("communityUi.email")}</label>
                                            <input
                                                type="email"
                                                required
                                                placeholder={t("communityUi.emailNotice")}
                                                value={postForm.submitterEmail}
                                                onChange={(e) => setPostForm({ ...postForm, submitterEmail: e.target.value })}
                                            />
                                        </div>
                                    </div>

                                    <div className="form-row">
                                        <div className="form-group">
                                            <label>{t("communityUi.category")}</label>
                                            <select
                                                value={postForm.category}
                                                onChange={(e) => setPostForm({ ...postForm, category: e.target.value })}
                                            >
                                                {BLOG_CATEGORIES.map(([val, label, icon]) => (
                                                    <option key={val} value={val}>{icon} {t(`communityUi.${BLOG_CATEGORY_KEYS[val]}`, label)}</option>
                                                ))}
                                            </select>
                                        </div>
                                        <div className="form-group">
                                            <label>{t("communityUi.tags")}</label>
                                            <input
                                                type="text"
                                                placeholder={t("communityUi.tagsExample")}
                                                value={postForm.tags}
                                                onChange={(e) => setPostForm({ ...postForm, tags: e.target.value })}
                                            />
                                        </div>
                                    </div>

                                    <div className="form-group">
                                        <label>{t("communityUi.cover")}</label>
                                        <input
                                            type="url"
                                            placeholder="https://example.com/field-photo.jpg"
                                            value={postForm.coverImage}
                                            onChange={(e) => setPostForm({ ...postForm, coverImage: e.target.value })}
                                        />
                                    </div>

                                    <div className="form-group">
                                        <label>{t("communityUi.summary")}</label>
                                        <textarea
                                            rows="2"
                                            placeholder={t("communityUi.summaryExample")}
                                            value={postForm.excerpt}
                                            onChange={(e) => setPostForm({ ...postForm, excerpt: e.target.value })}
                                        />
                                    </div>

                                    <div className="form-group">
                                        <label>{t("communityUi.content")}</label>
                                        <textarea
                                            rows="8"
                                            required
                                            placeholder={t("communityUi.contentExample")}
                                            value={postForm.content}
                                            onChange={(e) => setPostForm({ ...postForm, content: e.target.value })}
                                        />
                                    </div>

                                    <div className="form-actions-row">
                                        <button type="submit" disabled={loading} className="btn-submit-action">
                                            {loading ? t("communityUi.submitting") : `🚀 ${t("communityUi.submitReview")}`}
                                        </button>
                                    </div>
                                </form>
                            ) : (
                                <form onSubmit={submitThread} className="modern-form">
                                    <div className="form-info-notice">
                                        💡 <strong>{t("communityUi.forumTip")}</strong> {t("communityUi.forumTipText")}
                                    </div>

                                    <div className="form-group">
                                        <label>{t("communityUi.question")}</label>
                                        <input
                                            type="text"
                                            required
                                            placeholder={t("communityUi.questionExample")}
                                            value={threadForm.title}
                                            onChange={(e) => setThreadForm({ ...threadForm, title: e.target.value })}
                                        />
                                    </div>

                                    <div className="form-row">
                                        <div className="form-group">
                                            <label>{t("communityUi.yourName")}</label>
                                            <input
                                                type="text"
                                                required
                                                placeholder={t("communityUi.nameExample")}
                                                value={threadForm.authorName}
                                                onChange={(e) => setThreadForm({ ...threadForm, authorName: e.target.value })}
                                            />
                                        </div>
                                        <div className="form-group">
                                            <label>{t("communityUi.forumCategory")}</label>
                                            <select
                                                value={threadForm.categorySlug}
                                                onChange={(e) => setThreadForm({ ...threadForm, categorySlug: e.target.value })}
                                            >
                                                {categories.map(c => (
                                                    <option key={c._id} value={c.slug}>{c.name}</option>
                                                ))}
                                            </select>
                                        </div>
                                    </div>

                                    <div className="form-group">
                                        <label>{t("communityUi.details")}</label>
                                        <textarea
                                            rows="6"
                                            required
                                            placeholder={t("communityUi.detailsExample")}
                                            value={threadForm.body}
                                            onChange={(e) => setThreadForm({ ...threadForm, body: e.target.value })}
                                        />
                                    </div>

                                    <div className="form-actions-row">
                                        <button type="submit" disabled={loading} className="btn-submit-action">
                                            {loading ? t("communityUi.publishing") : `💬 ${t("communityUi.start")}`}
                                        </button>
                                    </div>
                                </form>
                            )}
                        </div>
                    </div>
                )}

                {/* ============================================================== */}
                {/* 4. NOTIFICATIONS TAB: Approval Tracking */}
                {/* ============================================================== */}
                {tab === "notifications" && (
                    <div className="tab-view-content">
                        <div className="notifications-container glass-panel">
                            <h2>{t("communityUi.approval")}</h2>
                            <p className="section-desc">
                                {t("communityUi.approvalHint")}
                            </p>

                            <div className="notif-query-row">
                                <input
                                    type="email"
                                    placeholder={t("communityUi.emailSearch")}
                                    value={notificationEmail}
                                    onChange={(e) => setNotificationEmail(e.target.value)}
                                />
                                <button
                                    type="button"
                                    onClick={loadNotifications}
                                    disabled={notifLoading}
                                    className="btn-query"
                                >
                                    {notifLoading ? t("communityUi.checking") : `🔍 ${t("communityUi.checkStatus")}`}
                                </button>
                            </div>

                            <div className="notif-cards-list">
                                {notifications.length === 0 ? (
                                    <div className="empty-state-panel">
                                        <span className="empty-emoji">🔔</span>
                                        <p>{t("communityUi.noNotifications")}</p>
                                    </div>
                                ) : (
                                    notifications.map(note => (
                                        <div key={note._id} className="notif-item-card glass-panel">
                                            <div className="notif-header">
                                                <span className={`notif-type-tag ${note.type}`}>
                                                    {note.type?.toUpperCase()}
                                                </span>
                                                <span className="notif-time">{new Date(note.createdAt).toLocaleString()}</span>
                                            </div>
                                            <h4>{note.title}</h4>
                                            <p>{note.message}</p>
                                        </div>
                                    ))
                                )}
                            </div>
                        </div>
                    </div>
                )}
            </div>

            {/* ============================================================== */}
            {/* READER MODAL: Full Article & Comments */}
            {/* ============================================================== */}
            {selectedPost && (
                <div className="reader-modal-overlay" onClick={() => setSelectedPost(null)}>
                    <div className="reader-modal glass-panel" onClick={(e) => e.stopPropagation()}>
                        <div className="reader-modal-header">
                            <span className="reader-category-pill">
                                {t(`communityUi.${BLOG_CATEGORY_KEYS[selectedPost.category]}`, BLOG_CATEGORIES.find(([id]) => id === selectedPost.category)?.[1] || selectedPost.category)}
                            </span>
                            <button className="reader-close-btn" onClick={() => setSelectedPost(null)}>✕</button>
                        </div>

                        {selectedPost.coverImage && (
                            <img src={selectedPost.coverImage} alt={selectedPost.title} className="reader-banner-img" />
                        )}

                        <h2 className="reader-post-title">{selectedPost.title}</h2>

                        <div className="reader-meta-bar">
                            <div className="reader-author-info">
                                <div className="avatar-circle">
                                    {(selectedPost.authorName || "A")[0].toUpperCase()}
                                </div>
                                <div>
                                    <div className="author-name">{selectedPost.authorName}</div>
                                    <div className="post-date">
                                        {t("communityUi.publishedOn")} {new Date(selectedPost.publishedAt || selectedPost.createdAt).toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" })}
                                    </div>
                                </div>
                            </div>
                            <span className="reader-view-count">👁️ {selectedPost.viewCount || 0} {t("communityUi.views")}</span>
                        </div>

                        <div className="reader-article-content">
                            {(selectedPost.content || "").split("\n\n").map((para, idx) => (
                                <p key={idx}>{para}</p>
                            ))}
                        </div>

                        {/* Comments Section */}
                        <div className="reader-comments-section">
                            <h3>{t("communityUi.comments")} ({(selectedPost.comments || []).length})</h3>

                            <div className="comments-list">
                                {(selectedPost.comments || []).length === 0 ? (
                                    <p className="no-comments-msg">{t("communityUi.noComments")}</p>
                                ) : (
                                    selectedPost.comments.map(c => (
                                        <div key={c._id} className="comment-bubble">
                                            <div className="comment-header">
                                                <span className="comment-author"><strong>{c.authorName}</strong></span>
                                                <span className="comment-date">{new Date(c.createdAt).toLocaleDateString()}</span>
                                            </div>
                                            <p className="comment-body">{c.content}</p>
                                        </div>
                                    ))
                                )}
                            </div>

                            {/* Add Comment Form / Gate */}
                            {isAuthenticated ? (
                                <form onSubmit={handleAddComment} className="comment-input-form">
                                    <div className="comment-inputs-row">
                                        <input
                                            type="text"
                                            placeholder={t("communityUi.yourNamePlaceholder")}
                                            value={commentAuthor}
                                            onChange={(e) => setCommentAuthor(e.target.value)}
                                            className="comment-author-input"
                                        />
                                    </div>
                                    <div className="comment-textarea-wrap">
                                        <textarea
                                            rows="3"
                                            required
                                            placeholder={t("communityUi.addComment")}
                                            value={commentText}
                                            onChange={(e) => setCommentText(e.target.value)}
                                        />
                                        <button
                                            type="submit"
                                            disabled={submittingComment}
                                            className="btn-post-comment"
                                        >
                                            {submittingComment ? t("communityUi.posting") : t("communityUi.postComment")}
                                        </button>
                                    </div>
                                </form>
                            ) : (
                                <div className="comment-login-gate">
                                    <span className="comment-gate-icon">🔒</span>
                                    <p>{t("communityUi.loginCommentHint")}</p>
                                    <button
                                        type="button"
                                        className="btn-login-prompt"
                                        onClick={() => navigate("/login?redirect=" + encodeURIComponent("/community"))}
                                    >
                                        {t("communityUi.loginComment")}
                                    </button>
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            )}

            {/* ============================================================== */}
            {/* THREAD MODAL: Full Discussion, Verified Solution & Replies */}
            {/* ============================================================== */}
            {selectedThread && (
                <div className="reader-modal-overlay" onClick={() => setSelectedThread(null)}>
                    <div className="reader-modal glass-panel" onClick={(e) => e.stopPropagation()}>
                        <div className="reader-modal-header">
                            <div className="thread-modal-tags">
                                <span className="thread-cat-badge" style={{ color: selectedThread.category?.color || "#10b981" }}>
                                    {selectedThread.category?.name || t("communityUi.general")}
                                </span>
                                {selectedThread.isSolved ? (
                                    <span className="solved-badge">✓ {t("communityUi.solvedState")}</span>
                                ) : (
                                    <span className="open-badge">💬 {t("communityUi.openDiscussion")}</span>
                                )}
                            </div>
                            <button className="reader-close-btn" onClick={() => setSelectedThread(null)}>✕</button>
                        </div>

                        <h2 className="reader-post-title">{selectedThread.title}</h2>

                        <div className="reader-meta-bar">
                            <div className="reader-author-info">
                                <div className="avatar-circle">
                                    {(selectedThread.authorName || "F")[0].toUpperCase()}
                                </div>
                                <div>
                                    <div className="author-name">{selectedThread.authorName}</div>
                                    <div className="post-date">
                                        {t("communityUi.startedOn")} {new Date(selectedThread.createdAt).toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" })}
                                    </div>
                                </div>
                            </div>
                            <div className="thread-top-actions">
                                <button
                                    type="button"
                                    className="upvote-pill"
                                    onClick={() => handleUpvoteThread(selectedThread._id)}
                                >
                                    ▲ {selectedThread.guestUpvoteCount || selectedThread.upvotes?.length || 0} {t("communityUi.upvotes")}
                                </button>
                                <button
                                    type="button"
                                    className="btn-report-flag"
                                    onClick={() => reportItem("forum-thread", selectedThread._id)}
                                    title="Report to admin"
                                >
                                    🚩 {t("communityUi.report")}
                                </button>
                            </div>
                        </div>

                        <div className="thread-question-box">
                            <p>{selectedThread.body}</p>
                        </div>

                        {/* Replies & Solutions */}
                        <div className="reader-comments-section">
                            <h3>{t("communityUi.answers")} ({replies.length})</h3>

                            <div className="replies-flow-list">
                                {replies.length === 0 ? (
                                    <p className="no-comments-msg">{t("communityUi.noReplies")}</p>
                                ) : (
                                    replies.map(reply => (
                                        <div
                                            key={reply._id}
                                            className={`reply-card ${reply.isSolution ? "solution-highlight" : ""}`}
                                        >
                                            {reply.isSolution && (
                                                <div className="solution-verified-ribbon">
                                                    ⭐ {t("communityUi.verified")}
                                                </div>
                                            )}
                                            <div className="reply-header">
                                                <div className="reply-author-info">
                                                    <span className="author-avatar-small">{(reply.authorName || "C")[0].toUpperCase()}</span>
                                                    <strong>{reply.authorName}</strong>
                                                </div>
                                                <div className="reply-meta-right">
                                                    <span className="reply-date">{new Date(reply.createdAt).toLocaleDateString()}</span>
                                                    <button
                                                        type="button"
                                                        className="mini-report-btn"
                                                        onClick={() => reportItem("forum-reply", reply._id)}
                                                        title="Report inappropriate answer"
                                                    >
                                                        🚩
                                                    </button>
                                                </div>
                                            </div>
                                            <div className="reply-body-text">
                                                {(reply.body || "").split("\n\n").map((p, idx) => (
                                                    <p key={idx}>{p}</p>
                                                ))}
                                            </div>
                                        </div>
                                    ))
                                )}
                            </div>

                            {/* Post a Reply Form / Gate */}
                            {isAuthenticated ? (
                                <form onSubmit={submitReply} className="comment-input-form">
                                    <h4>{t("communityUi.contribute")}</h4>
                                    <div className="comment-inputs-row">
                                        <input
                                            type="text"
                                            placeholder={t("communityUi.yourCredentials")}
                                            value={replyAuthor}
                                            onChange={(e) => setReplyAuthor(e.target.value)}
                                            className="comment-author-input"
                                        />
                                    </div>
                                    <div className="comment-textarea-wrap">
                                        <textarea
                                            rows="3"
                                            required
                                            placeholder={t("communityUi.answerPlaceholder")}
                                            value={replyBody}
                                            onChange={(e) => setReplyBody(e.target.value)}
                                        />
                                        <button
                                            type="submit"
                                            disabled={submittingReply}
                                            className="btn-post-comment"
                                        >
                                            {submittingReply ? t("communityUi.submitting") : `💬 ${t("communityUi.submitAnswer")}`}
                                        </button>
                                    </div>
                                </form>
                            ) : (
                                <div className="comment-login-gate">
                                    <span className="comment-gate-icon">🔒</span>
                                    <p>{t("communityUi.loginReplyHint")}</p>
                                    <button
                                        type="button"
                                        className="btn-login-prompt"
                                        onClick={() => navigate("/login?redirect=" + encodeURIComponent("/community"))}
                                    >
                                        {t("communityUi.loginReply")}
                                    </button>
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}

export default Community;
