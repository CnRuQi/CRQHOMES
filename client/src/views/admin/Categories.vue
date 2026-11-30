<template>
  <div class="categories-page">
    <div class="page-header">
      <h1 class="page-title">分类管理</h1>
      <button ref="createButtonRef" type="button" class="btn btn-primary" @click="openCreateModal">
        <Icon name="add" :size="18" /> 新建分类
      </button>
    </div>

    <div v-if="loading" class="loading">
      <div class="spinner"></div>
    </div>

    <template v-else>
      <div v-if="loadError" class="load-error" role="alert">
        <span>分类加载失败，请稍后重试</span>
        <button
          type="button"
          class="btn btn-sm btn-secondary load-error-retry"
          @click="fetchCategories"
        >
          重试
        </button>
      </div>

      <template v-else>
        <div class="categories-grid">
          <div
            v-for="category in categories"
            :key="category.id"
            class="category-card glass-card"
            data-reveal="up"
          >
            <div class="category-info">
              <h2 class="category-name">{{ category.name }}</h2>
              <p class="category-slug">{{ category.slug }}</p>
              <p v-if="category.description" class="category-desc">
                {{ category.description }}
              </p>
              <div class="category-meta">
                <span class="post-count">
                  {{ category.post_count || 0 }} 篇已发布<template v-if="category.draft_count">
                    · {{ category.draft_count }} 篇草稿
                  </template>
                </span>
              </div>
            </div>
            <div class="category-actions">
              <button
                type="button"
                class="btn btn-sm btn-secondary"
                @click="editCategory(category, $event)"
              >
                编辑
              </button>
              <button
                v-if="
                  router &&
                  (category.total_post_count || category.post_count || category.draft_count)
                "
                type="button"
                class="btn btn-sm btn-ghost"
                @click="viewCategoryPosts(category)"
              >
                查看文章
              </button>
              <button
                type="button"
                class="btn btn-sm btn-danger"
                :disabled="deletingIds.has(category.id)"
                @click="handleDelete(category)"
              >
                删除
              </button>
            </div>
          </div>
        </div>

        <EmptyState v-if="!categories.length" icon="folder" text="暂无分类" glass>
          <button type="button" class="btn btn-primary mt-md" @click="openCreateModal">
            创建第一个分类
          </button>
        </EmptyState>
      </template>
    </template>

    <!-- 模态框 -->
    <Teleport to="body">
      <Transition name="modal-fade">
        <div v-if="showModal" class="modal-overlay" @click.self="closeModal">
          <div
            ref="modalRef"
            class="modal glass-card"
            role="dialog"
            aria-modal="true"
            aria-labelledby="category-modal-title"
          >
            <div class="modal-header">
              <h2 id="category-modal-title">
                {{ editingCategory ? '编辑分类' : '新建分类' }}
              </h2>
              <button
                type="button"
                class="close-btn"
                aria-label="关闭"
                :disabled="submitting"
                @click="closeModal"
              >
                ✕
              </button>
            </div>

            <form class="modal-body" @submit.prevent="handleSubmit">
              <div class="form-group">
                <label for="category-name" class="form-label">分类名称 *</label>
                <input
                  id="category-name"
                  v-model="form.name"
                  type="text"
                  class="form-input"
                  placeholder="请输入分类名称"
                  required
                />
              </div>

              <div class="form-group">
                <label for="category-slug" class="form-label">分类别名 *</label>
                <input
                  id="category-slug"
                  v-model="form.slug"
                  type="text"
                  class="form-input"
                  placeholder="用于URL，如：tech"
                  pattern="[a-z0-9\-]+"
                  title="仅允许小写字母、数字和连字符"
                  required
                />
                <p class="form-hint">仅允许小写字母、数字和连字符（-）</p>
              </div>

              <div class="form-group">
                <label for="category-description" class="form-label">描述</label>
                <textarea
                  id="category-description"
                  v-model="form.description"
                  class="form-textarea"
                  placeholder="分类描述（选填）"
                  rows="3"
                ></textarea>
              </div>

              <div class="form-group">
                <label for="category-sort" class="form-label">排序</label>
                <input
                  id="category-sort"
                  v-model.number="form.sort"
                  type="number"
                  class="form-input"
                  placeholder="数字越小越靠前"
                />
              </div>

              <div class="modal-footer">
                <button
                  type="button"
                  class="btn btn-secondary"
                  :disabled="submitting"
                  @click="closeModal"
                >
                  取消
                </button>
                <button type="submit" class="btn btn-primary" :disabled="submitting">
                  {{ submitting ? '保存中...' : '保存' }}
                </button>
              </div>
            </form>
          </div>
        </div>
      </Transition>
    </Teleport>
  </div>
</template>

<script setup>
import { ref, onMounted, onUnmounted, watch, nextTick } from 'vue'
import { useRouter } from 'vue-router'
import { getCategories, createCategory, updateCategory, deleteCategory } from '@/api/category'
import { setBodyScrollLock } from '@/assets/js/utils'
import Icon from '@/components/Icon.vue'
import EmptyState from '@/components/EmptyState.vue'
import { useToast } from '@/composables/useToast'

const router = useRouter()
const toast = useToast()
const loading = ref(false)
const loadError = ref(false)
const categories = ref([])
const deletingIds = ref(new Set())
const showModal = ref(false)
const submitting = ref(false)
const editingCategory = ref(null)
const modalRef = ref(null)
const createButtonRef = ref(null)
let modalOpener = null

const form = ref({
  name: '',
  slug: '',
  description: '',
  sort: 0,
})

async function fetchCategories() {
  loading.value = true
  loadError.value = false
  try {
    const res = await getCategories()
    categories.value = res.data.categories
  } catch (error) {
    console.error('获取分类失败:', error)
    loadError.value = true
    toast.error('加载分类失败')
  } finally {
    loading.value = false
  }
}

function openCreateModal(event) {
  if (submitting.value) return
  modalOpener = event?.currentTarget || document.activeElement
  editingCategory.value = null
  form.value = { name: '', slug: '', description: '', sort: 0 }
  showModal.value = true
}

function editCategory(category, event) {
  if (submitting.value) return
  modalOpener = event?.currentTarget || document.activeElement
  editingCategory.value = category
  form.value = {
    name: category.name,
    slug: category.slug,
    description: category.description || '',
    sort: category.sort || 0,
  }
  showModal.value = true
}

function closeModal() {
  if (submitting.value) return
  showModal.value = false
  editingCategory.value = null
  form.value = {
    name: '',
    slug: '',
    description: '',
    sort: 0,
  }
}

async function handleSubmit() {
  submitting.value = true
  const isEdit = !!editingCategory.value
  try {
    if (isEdit) {
      await updateCategory(editingCategory.value.id, form.value)
    } else {
      await createCategory(form.value)
    }
    submitting.value = false
    modalOpener = createButtonRef.value
    closeModal()
    await fetchCategories()
    toast.success(isEdit ? '分类更新成功' : '分类创建成功')
  } catch (error) {
    toast.error('操作失败: ' + (error.message || '未知错误'))
  } finally {
    submitting.value = false
  }
}

function viewCategoryPosts(category) {
  router?.push({ path: '/admin/posts', query: { category: category.slug } })
}

async function handleDelete(category) {
  if (deletingIds.value.has(category.id)) return
  if (!confirm(`确定删除分类 "${category.name}" 吗？如果该分类下有文章，需要先转移或删除文章。`)) {
    return
  }

  deletingIds.value = new Set(deletingIds.value).add(category.id)
  try {
    await deleteCategory(category.id)
    await fetchCategories()
    toast.success('分类删除成功')
  } catch (error) {
    const msg = error.message || '未知错误'
    // 优先读后端给的结构化字段；正则只作旧版本降级，避免把中文文案当成接口契约
    const count = error?.data?.postCount ?? String(msg).match(/该分类下还有 (\d+) 篇文章/)?.[1]
    if (count !== undefined && count !== null && count !== '') {
      toast.warning(`该分类下还有 ${count} 篇文章（含草稿），请先在「文章管理」按分类筛选并转移`)
    } else {
      toast.error('删除失败: ' + msg)
    }
  } finally {
    const next = new Set(deletingIds.value)
    next.delete(category.id)
    deletingIds.value = next
  }
}

// Esc 是键盘用户唯一的退出方式：模态打开期间才挂监听，避免常驻全局
function handleKeydown(e) {
  if (e.key === 'Escape') {
    closeModal()
    return
  }
  if (e.key !== 'Tab' || !modalRef.value) return

  const focusable = modalRef.value.querySelectorAll(
    'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'
  )
  if (!focusable.length) return

  const first = focusable[0]
  const last = focusable[focusable.length - 1]
  if (
    e.shiftKey &&
    (document.activeElement === first || !modalRef.value.contains(document.activeElement))
  ) {
    e.preventDefault()
    last.focus()
  } else if (
    !e.shiftKey &&
    (document.activeElement === last || !modalRef.value.contains(document.activeElement))
  ) {
    e.preventDefault()
    first.focus()
  }
}

// 模态打开期间：挂 Esc 监听 + 锁背景滚动（与移动端菜单的做法保持一致）
watch(showModal, async (open) => {
  setBodyScrollLock(open)
  if (open) {
    document.addEventListener('keydown', handleKeydown)
    await nextTick()
    modalRef.value?.querySelector('#category-name')?.focus()
  } else {
    document.removeEventListener('keydown', handleKeydown)
    const opener = modalOpener
    modalOpener = null
    await nextTick()
    if (opener?.isConnected) opener.focus()
  }
})

onMounted(() => {
  fetchCategories()
})

onUnmounted(() => {
  document.removeEventListener('keydown', handleKeydown)
  // 模态开着时被 401 踢走或路由跳走，必须释放滚动锁，否则页面再也滚不动
  setBodyScrollLock(false)
})
</script>

<style scoped>
/* ============================================================
   分类管理：与前台「一张纸」同源，
   卡片只靠发丝线与留白分层，不加投影。
   ============================================================ */
.categories-page {
  max-width: var(--max-width);
}

.categories-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 17rem), 1fr));
  gap: var(--space-5);
}

.category-card {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: var(--space-5);
  padding: var(--space-6);
  background: var(--bg-elevated);
  border: 1px solid var(--border-hairline);
  border-radius: var(--radius-lg);
  transition: border-color var(--dur-fast) var(--ease-standard);
}

.category-card:hover {
  border-color: var(--border-hover);
}

.category-info {
  min-width: 0;
}

.category-name {
  color: var(--text-primary);
  font-family: var(--font-display);
  font-size: var(--fs-lg);
  font-weight: var(--weight-semibold);
  letter-spacing: var(--tracking-tight);
  overflow-wrap: break-word;
}

.category-slug {
  margin-top: var(--space-1);
  color: var(--text-disabled);
  font-family: var(--font-mono);
  font-size: var(--fs-micro);
  letter-spacing: var(--tracking-wide);
}

.category-desc {
  margin-top: var(--space-3);
  color: var(--text-secondary);
  font-size: var(--fs-caption);
  line-height: var(--leading-relaxed);
}

.category-meta {
  margin-top: var(--space-4);
}

.post-count {
  display: inline-flex;
  align-items: center;
  padding: 0.15rem var(--space-3);
  background: var(--tint-primary-weak);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-full);
  color: var(--text-muted);
  font-size: var(--fs-micro);
  font-variant-numeric: tabular-nums;
}

.category-actions {
  display: flex;
  gap: var(--space-2);
  margin-top: auto;
}

/* ---------- 模态框 ---------- */
.modal-overlay {
  position: fixed;
  inset: 0;
  z-index: var(--z-modal);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: var(--space-6);
  background: color-mix(in srgb, var(--ink-900) 52%, transparent);
}

/* 手机端不做背景模糊：成本高、收益低，与前台同一策略 */
@media (min-width: 769px) {
  .modal-overlay {
    backdrop-filter: blur(4px);
    -webkit-backdrop-filter: blur(4px);
  }
}

.modal {
  width: 100%;
  max-width: 32rem;
  max-height: 90vh;
  overflow-y: auto;
  animation: modalZoomIn var(--dur-normal) var(--ease-out);
}

.modal-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-4);
  padding: var(--space-5) var(--space-6);
  border-bottom: 1px solid var(--border-hairline);
}

.modal-header h2 {
  color: var(--text-primary);
  font-family: var(--font-display);
  font-size: var(--fs-lg);
  font-weight: var(--weight-semibold);
  letter-spacing: var(--tracking-tight);
}

.close-btn {
  display: inline-flex;
  flex: 0 0 auto;
  align-items: center;
  justify-content: center;
  min-width: 2.75rem;
  min-height: 2.75rem;
  border-radius: var(--radius-sm);
  color: var(--text-muted);
  font-size: var(--fs-lead);
  line-height: 1;
  transition:
    background-color var(--dur-fast) var(--ease-standard),
    color var(--dur-fast) var(--ease-standard);
}

.close-btn:hover:not(:disabled) {
  background: var(--tint-primary-weak);
  color: var(--text-primary);
}

.modal-body {
  padding: var(--space-6);
}

.modal-footer {
  display: flex;
  justify-content: flex-end;
  gap: var(--space-2);
  margin-top: var(--space-6);
}

/* 模态框遮罩淡入/淡出（退出过渡） */
.modal-fade-enter-active {
  transition: opacity var(--dur-normal) var(--ease-standard);
}

.modal-fade-leave-active {
  transition: opacity var(--dur-fast) var(--ease-standard);
}

.modal-fade-enter-from,
.modal-fade-leave-to {
  opacity: 0;
}

@keyframes modalZoomIn {
  from {
    opacity: 0;
    transform: scale(0.95) translateY(12px);
  }
  to {
    opacity: 1;
    transform: scale(1) translateY(0);
  }
}

@media (max-width: 768px) {
  .categories-grid {
    grid-template-columns: 1fr;
  }

  /* 移动端模态框：底部弹出式（Bottom Sheet） */
  .modal-overlay {
    align-items: flex-end;
    padding: 0;
  }

  .modal {
    max-width: 100%;
    max-height: 92vh;
    border-radius: var(--radius-lg) var(--radius-lg) 0 0;
    padding-bottom: var(--safe-bottom);
    animation: modalSlideUp var(--dur-normal) var(--ease-out);
  }

  .modal-footer {
    flex-direction: column-reverse;
  }

  .modal-footer .btn {
    width: 100%;
  }
}

@keyframes modalSlideUp {
  from {
    transform: translateY(100%);
  }
  to {
    transform: translateY(0);
  }
}
</style>
