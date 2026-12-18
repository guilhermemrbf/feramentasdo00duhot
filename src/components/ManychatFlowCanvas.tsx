import {
  Background,
  Controls,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import { CalendarDays, MessageSquare, Send, UserCheck, UserPlus, Link2 } from "lucide-react";
import type { FlowStep, FlowStepId } from "@/lib/manychat-flow";
import "@xyflow/react/dist/style.css";

type Graph = ReturnType<typeof import("@/lib/manychat-flow").buildDirectFlow>;
type StageNode = Node<FlowStep & { outgoing: boolean }, "stage">;
const icons = {
  post: CalendarDays,
  comment: MessageSquare,
  opening: Send,
  check: UserCheck,
  follow: UserPlus,
  delivery: Link2,
  question: MessageSquare,
  invite: Link2,
};

function Stage({ data }: NodeProps<StageNode>) {
  const Icon = icons[data.id];

  return (
    <div className="w-44 rounded-xl border border-border bg-card px-3 py-2.5 text-card-foreground shadow-sm">
      {data.id !== "post" && (
        <Handle type="target" position={data.id === "follow" ? Position.Top : Position.Left} />
      )}
      <div className="flex items-center gap-2 text-sm font-semibold">
        <Icon size={15} className="text-primary" />
        {data.title}
      </div>
      <p className="mt-1 line-clamp-3 break-words text-xs text-muted-foreground">{data.detail}</p>
      {data.outgoing && <Handle type="source" position={Position.Right} />}
      {data.id === "check" && <Handle type="source" id="branch" position={Position.Bottom} />}
      {data.id === "check" && (
        <Handle type="target" id="retry" position={Position.Bottom} style={{ left: "76%" }} />
      )}
    </div>
  );
}

const nodeTypes = { stage: Stage };

export function ManychatFlowCanvas({
  graph,
  onStage,
  readOnly = false,
}: {
  graph: Graph;
  readOnly?: boolean;
  onStage: (id: FlowStepId) => void;
}) {
  return (
    <section className="rounded-xl border border-border bg-background">
      <div className="border-b border-border px-4 py-3">
        <h3 className="text-sm font-semibold">Fluxo do Reel</h3>
        <p className="text-xs text-muted-foreground">
          {readOnly
            ? "Selecione uma etapa para conferir os detalhes do fluxo salvo."
            : "Selecione uma etapa para editar ou conferir a condição."}
        </p>
      </div>
      <div
        className="h-[330px] overflow-hidden rounded-b-xl bg-muted/30"
        aria-label="Diagrama do fluxo"
      >
        <ReactFlow
          colorMode="system"
          fitView
          fitViewOptions={{ padding: 0.15, maxZoom: 1 }}
          minZoom={0.25}
          maxZoom={1.6}
          nodeTypes={nodeTypes}
          nodes={graph.nodes.map((step) => ({
            id: step.id,
            position: { x: step.x, y: step.y },
            data: { ...step, outgoing: graph.edges.some((edge) => edge.source === step.id) },
            type: "stage",
            ariaLabel: step.title,
          }))}
          edges={graph.edges.map((edge) => ({
            ...edge,
            id: edge.source + "-" + edge.target,
            ...(edge.target === "follow" ? { sourceHandle: "branch" } : {}),
            ...(edge.retry ? { targetHandle: "retry", style: { strokeDasharray: "4 3" } } : {}),
            markerEnd: { type: MarkerType.ArrowClosed },
            labelBgPadding: [4, 2],
          }))}
          nodesDraggable={false}
          nodesConnectable={false}
          deleteKeyCode={null}
          onNodeClick={(_, node) => onStage(node.data.id)}
          proOptions={{ hideAttribution: true }}
        >
          <Background gap={16} size={1} />
          <Controls showInteractive={false} />
        </ReactFlow>
      </div>
      <div className="flex flex-wrap gap-2 border-t border-border p-3">
        {graph.nodes.map((step) => (
          <button
            key={step.id}
            type="button"
            className="rounded-md border border-border px-2 py-1 text-xs"
            onClick={() => onStage(step.id)}
          >
            {step.title}
          </button>
        ))}
      </div>
    </section>
  );
}
