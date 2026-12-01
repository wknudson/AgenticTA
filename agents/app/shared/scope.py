"""Keep model-selected resources inside the class authorized for this run."""
from contextlib import contextmanager
from contextvars import ContextVar

from .db import connect

_class_scope: ContextVar[int | None] = ContextVar("agent_class_scope", default=None)


@contextmanager
def class_scope(class_id: int | None):
    token = _class_scope.set(class_id)
    try:
        yield
    finally:
        _class_scope.reset(token)


def validate_resources(args: dict, class_id: int | None) -> None:
    if class_id is None:
        return  # Explicit global administrator/internal runs.
    if "class_id" in args and args["class_id"] != class_id:
        raise PermissionError("The action targets a different class.")
    resources = {
        "file_id": ("library_files", "file_id"),
        "draft_file_id": ("library_files", "file_id"),
        "assignment_id": ("assignments", "assignment_id"),
        "activity_id": ("study_activities", "activity_id"),
        "package_id": ("unit_packages", "package_id"),
        "event_ids": ("calendar_events", "event_id"),
    }
    with connect() as conn:
        for key, (table, column) in resources.items():
            value = args.get(key)
            if value is None:
                continue
            ids = value if key.endswith("_ids") and isinstance(value, list) else [value]
            for resource_id in ids:
                if type(resource_id) is not int:
                    raise PermissionError("Invalid resource ID in the proposed action.")
                row = conn.execute(f"SELECT class_id FROM {table} WHERE {column} = ?", (resource_id,)).fetchone()
                if row is None or row["class_id"] != class_id:
                    raise PermissionError("The action references a resource outside this class.")


def validate_tool_scope(args: dict) -> None:
    validate_resources(args, _class_scope.get())
