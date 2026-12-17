/** 岗位标识固定；当前职责与任职由组织模块独立维护。 */
export const positionKeys = ['supervisor', 'media', 'design', 'touchpoint'] as const;
export type PositionKey = typeof positionKeys[number];
export interface OrganizationReference { label: string; url: string }
export interface PositionContent {
  responsibilities: string;
  deliverables: string;
  collaboration: string;
  references: OrganizationReference[];
}
export const positionNames: Record<PositionKey, string> = {
  supervisor: '前端主管', media: '新媒体运营', design: '视觉设计', touchpoint: '用户触点运营',
};
export const initialPositions: Array<PositionContent & { key: PositionKey }> = [
  { key: 'supervisor', responsibilities: '统筹前端规划、内容方向、预算、优先级和团队绩效。', deliverables: '年度总规划、运营方向与调整决定。', collaboration: '负责新媒体运营、视觉设计和用户触点运营的分工，协调排期与资源。', references: [] },
  { key: 'media', responsibilities: '制定内容计划和排期，分析数据，提出设计需求，负责即时帖的核实、排期和发布。', deliverables: '项目文档、内容与设计需求、视觉审查结果、帖子调整和流程优化方案。', collaboration: '向前端主管反馈进度。与视觉设计确认需求和交付，结合用户触点运营收集的问题调整选题。', references: [] },
  { key: 'design', responsibilities: '根据内容需求制作帖子和视觉素材，完成设计、修改和交付。', deliverables: '视觉设计交付稿、修订稿、可复用的视觉与内容资料。', collaboration: '与新媒体运营核对设计需求和修改意见，按需向用户触点运营了解用户反馈。优先级由前端主管确定。', references: [] },
  { key: 'touchpoint', responsibilities: '处理评论和私信，引导用户添加销售微信，发现并反馈用户问题和即时帖线索。', deliverables: '用户反馈、私域交接信息、经销售核对的客户来源信息。', collaboration: '向新媒体运营提供问题和线索，按需为视觉设计补充素材，与销售核对客户来源。', references: [] },
];
export interface OrganizationMember {
  id: string; name: string; positions: PositionKey[];
}
export interface OrganizationPosition extends PositionContent { key: PositionKey; name: string }
export interface OrganizationWorkspace { positions: OrganizationPosition[]; members: OrganizationMember[] }
